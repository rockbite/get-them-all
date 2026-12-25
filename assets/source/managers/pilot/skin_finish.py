"""Matte mannequin surface shared by gameplay and inventory exports."""


def apply_skin_finish(shader):
    shader.inputs["Roughness"].default_value = 0.96
    shader.inputs["Metallic"].default_value = 0
    # Blender's specular IOR level is half the glTF dielectric specular factor.
    shader.inputs["Specular IOR Level"].default_value = 0.055


def skin_pigment(rgba):
    """Preserve the concept's charcoal value when removing the plastic highlight."""
    r, g, b, a = rgba
    if max(r, g, b) < 0.09 and max(r, g, b) - min(r, g, b) < 0.025:
        return (1.82 * r, 1.82 * g, 1.82 * b, a)
    return (r, g, b, a)
