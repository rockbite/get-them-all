"""Pack Blender's manager GLBs for Get Them Out. Uses only Python's standard library."""
import argparse
import json
import struct
from pathlib import Path

from field_faces import field_face_sides

ROOT = Path(__file__).resolve().parent
WEAVE = ROOT.parents[2] / "src/game/managers/veil.png"
FORMATS = {5121: "B", 5123: "H", 5125: "I", 5126: "f"}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def pack(source, warmup=False, animation_only=False):
    raw = source.read_bytes()
    length, = struct.unpack_from("<I", raw, 12)
    doc = json.loads(raw[20:20 + length])
    original = raw[28 + length:]
    accessors = doc.pop("accessors")
    views = doc.pop("bufferViews")
    output = bytearray()
    doc["accessors"], doc["bufferViews"] = [], []

    def rows(index):
        a = accessors[index]
        view = views[a["bufferView"]]
        row = struct.Struct("<" + FORMATS[a["componentType"]] * WIDTHS[a["type"]])
        offset = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        stride = view.get("byteStride", row.size)
        return [row.unpack_from(original, offset + i * stride) for i in range(a["count"])]

    def write(values, shape, component, normalized=False, bounds=False):
        output.extend(bytes(-len(output) % 4))
        row = struct.Struct("<" + FORMATS[component] * WIDTHS[shape])
        data = b"".join(row.pack(*value) for value in values)
        a = dict(componentType=component, type=shape, count=len(values))
        # Missing bufferView is glTF's compact representation for an all-zero attribute.
        if any(data):
            a["bufferView"] = len(doc["bufferViews"])
            doc["bufferViews"].append(dict(buffer=0, byteOffset=len(output), byteLength=len(data)))
            output.extend(data)
        if normalized:
            a["normalized"] = True
        if bounds:
            a.update(min=list(map(min, zip(*values))), max=list(map(max, zip(*values))))
        doc["accessors"].append(a)
        return len(doc["accessors"]) - 1

    def copy(index, bounds=False):
        a = accessors[index]
        return write(rows(index), a["type"], a["componentType"], bounds=bounds)

    if not animation_only:
        mesh, = doc["meshes"]
        skin, = doc["skins"]
        # Root still drives the pose hierarchy. Only the six weighted bones need GPU slots.
        slots = [i for i, node in enumerate(skin["joints"]) if doc["nodes"][node]["name"] != "Root"]
        if len(slots) != 6:
            raise ValueError(f"Unexpected skeleton in {source}")
        matrices = rows(skin["inverseBindMatrices"])
        skin["inverseBindMatrices"] = write([matrices[i] for i in slots], "MAT4", 5126)
        skin["joints"] = [skin["joints"][i] for i in slots]

    for anim in doc.get("animations", []):
        copied = {}
        for sampler in anim["samplers"]:
            for key in ("input", "output"):
                index = sampler[key]
                if index not in copied:
                    copied[index] = copy(index, bounds=key == "input")
                sampler[key] = copied[index]

    if animation_only:
        for key in ("meshes", "skins", "materials", "extensionsUsed"):
            doc.pop(key, None)
        for node in doc["nodes"]:
            node.pop("mesh", None)
            node.pop("skin", None)
        return serialize(doc, output)

    fields = {"POSITION": [], "NORMAL": [], "COLOR_0": [], "TEXCOORD_0": [],
              "JOINTS_0": [], "WEIGHTS_0": [], "_FINISH": []}
    indices = []
    for primitive in mesh["primitives"]:
        attrs = primitive["attributes"]
        material = doc["materials"][primitive["material"]]
        pbr = material.get("pbrMetallicRoughness", {})
        spec = material.get("extensions", {}).get("KHR_materials_specular", {})
        textured = "baseColorTexture" in pbr
        if (set(pbr) - {"roughnessFactor", "metallicFactor", "baseColorTexture"} or
            set(material) - {"name", "pbrMetallicRoughness", "extensions", "doubleSided"} or
            set(material.get("extensions", {})) - {"KHR_materials_specular"} or
            set(spec) - {"specularFactor"} or not material.get("doubleSided") or
            primitive.get("mode", 4) != 4):
            raise ValueError(f"Unsupported surface in {source}: {material}")
        if textured:
            texture = doc["textures"][pbr["baseColorTexture"]["index"]]
            view = views[doc["images"][texture["source"]]["bufferView"]]
            offset = view.get("byteOffset", 0)
            if original[offset:offset + view["byteLength"]] != WEAVE.read_bytes():
                raise ValueError(f"Unknown texture in {source}")
        finish = tuple(round(x * 255) for x in (pbr.get("roughnessFactor", 1),
                       pbr.get("metallicFactor", 1), spec.get("specularFactor", 1), int(textured)))
        base = len(fields["POSITION"])
        for key in ("POSITION", "NORMAL", "COLOR_0"):
            fields[key].extend(rows(attrs[key]))
        count = len(fields["POSITION"]) - base
        fields["_FINISH"].extend([finish] * count)
        fields["TEXCOORD_0"].extend(rows(attrs["TEXCOORD_0"]) if textured else [(0, 0)] * count)
        for joints, weights in zip(rows(attrs["JOINTS_0"]), rows(attrs["WEIGHTS_0"])):
            if sorted(weights) != [0, 0, 0, 1]:
                raise ValueError(f"Expected rigid weights in {source}")
            fields["JOINTS_0"].append((slots.index(joints[weights.index(1)]), 0, 0, 0))
        fields["WEIGHTS_0"].extend([(255, 0, 0, 0)] * count)
        indices.extend((base + i,) for i, in rows(primitive["indices"]))

    if source.stem.endswith("-field") and not warmup:
        mesh.setdefault("extras", {})["fieldFaceSides"] = field_face_sides(fields["POSITION"], fields["JOINTS_0"], indices)

    if warmup:
        triangle = [index for index, in indices[:3]]
        fields = {key: [values[i] for i in triangle] for key, values in fields.items()}
        indices = [(0,), (1,), (2,)]

    attributes = {}
    for key, values in fields.items():
        component = 5121 if key in ("JOINTS_0", "WEIGHTS_0", "_FINISH") else 5126
        attributes[key] = write(values, "VEC" + str(len(values[0])), component,
                                normalized=key in ("WEIGHTS_0", "_FINISH"), bounds=key == "POSITION")
    mesh["primitives"] = [dict(attributes=attributes, indices=write(indices, "SCALAR", 5123), material=0)]
    doc["materials"] = [dict(name="Manager", doubleSided=True)]
    for key in ("extensionsUsed", "textures", "images", "samplers"):
        doc.pop(key, None)
    return serialize(doc, output)


def serialize(doc, output):
    doc["buffers"] = [dict(byteLength=len(output))]
    header = json.dumps(doc, separators=(",", ":")).encode()
    header += b" " * (-len(header) % 4)
    output.extend(bytes(-len(output) % 4))
    return (struct.pack("<4sIII4s", b"glTF", 2, 28 + len(header) + len(output), len(header), b"JSON")
            + header + struct.pack("<I4s", len(output), b"BIN\0") + output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("slugs", nargs="*")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    slugs = args.slugs or sorted(p.parent.name for p in ROOT.glob("*/*-field.glb"))
    for slug in slugs:
        for tier in ("field", "ui"):
            source = ROOT / slug / f"{slug}-{tier}.glb"
            if (args.output / source.name).resolve() == source:
                raise ValueError("Output would overwrite the Blender export")
            (args.output / source.name).write_bytes(pack(source))
    (args.output / "warmup.glb").write_bytes(pack(ROOT / "pilot/pilot-field.glb", warmup=True))
    (args.output / "field-idle.glb").write_bytes(pack(ROOT / "pilot/pilot-ui.glb", animation_only=True))
