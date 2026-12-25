export const apiVersion = 1;
function packageExports(host) {
"use strict";
var behavior = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // src/lte/eventClass/alien-pickup/index.ts
  var index_exports = {};
  __export(index_exports, {
    createEvent: () => createEvent
  });

  // event-host:three/webgpu
  var { AnimationMixer, Bone, Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, DataTexture, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Frustum, Group, LinearFilter, LoopOnce, Matrix4, Mesh, MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardMaterial, SkinnedMesh, SphereGeometry, TSL, Vector3 } = host["three/webgpu"];

  // src/lte/eventClass/alien-pickup/LightPools.ts
  var LightPools = class {
    constructor(scene) {
      this.scene = scene;
    }
    scene;
    parents = /* @__PURE__ */ new Set();
    spots = [];
    colors = [];
    layers = [];
    rgba;
    layer(parent, g) {
      const layer = { parent, g, start: 0, tint: new Color(), opacity: 1 };
      this.parents.add(parent);
      this.layers.push(layer);
      return layer;
    }
    positions;
    p = new Vector3();
    right = new Vector3();
    up = new Vector3();
    add(parent, x, y, z, size, tint = 16755279, opacity = 0.68, depth = 0) {
      this.parents.add(parent);
      this.spots.push({ parent, center: new Vector3(x, y, z), width: size, height: depth });
      const color = new Color(tint);
      for (let i = 0; i < 4; i++) this.colors.push(color.r, color.g, color.b, opacity);
      return this.spots[this.spots.length - 1];
    }
    build() {
      const g = new BufferGeometry(), uv = [], indices = [];
      for (let i = 0; i < this.spots.length; i++) {
        const j = i * 4;
        indices.push(j, j + 1, j + 2, j, j + 2, j + 3);
        uv.push(-1, -1, 1, -1, 1, 1, -1, 1);
      }
      for (const layer of this.layers) {
        layer.start = this.colors.length / 4;
        const n = layer.g.getAttribute("position").count;
        for (let i = 0; i < n; i++) {
          this.colors.push(0, 0, 0, 0);
          uv.push(0, 0);
        }
        for (const k of layer.g.index.array) indices.push(k + layer.start);
        layer.g.dispose();
      }
      this.positions = new Float32BufferAttribute(new Float32Array(this.colors.length / 4 * 3), 3);
      g.setAttribute("position", this.positions);
      this.rgba = new Float32BufferAttribute(this.colors, 4);
      g.setAttribute("color", this.rgba);
      g.setAttribute("uv", new Float32BufferAttribute(uv, 2));
      g.setIndex(indices);
      const material = new MeshBasicNodeMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        forceSinglePass: true
      });
      material.opacityNode = TSL.uv().dot(TSL.uv()).oneMinus().saturate().pow(3);
      material.outputNode = this.scene.output;
      const mesh = new Mesh(g, material);
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      this.scene.root.add(mesh);
    }
    update() {
      const { p, up, right, positions } = this;
      for (const parent of this.parents) if (parent.visible) parent.updateWorldMatrix(true, false);
      for (let i = 0; i < this.spots.length; i++) {
        const { parent, center, width, height } = this.spots[i];
        if (!parent.visible) {
          positions.array.fill(0, i * 12, i * 12 + 12);
          continue;
        }
        p.copy(center).applyMatrix4(parent.matrixWorld);
        if (height) {
          right.setFromMatrixColumn(parent.matrixWorld, 0).multiplyScalar(width);
          up.setFromMatrixColumn(parent.matrixWorld, 2).multiplyScalar(-height);
        } else {
          right.setFromMatrixColumn(this.scene.camera.matrixWorld, 0).multiplyScalar(width);
          up.setFromMatrixColumn(this.scene.camera.matrixWorld, 1).multiplyScalar(width);
        }
        for (let j = 0; j < 4; j++) {
          const a = j === 0 || j === 3 ? -1 : 1, b = j < 2 ? -1 : 1;
          positions.setXYZ(
            i * 4 + j,
            p.x + a * right.x + b * up.x,
            p.y + a * right.y + b * up.y,
            p.z + a * right.z + b * up.z
          );
        }
      }
      for (const layer of this.layers) {
        const { parent, g, start, tint, opacity } = layer;
        const pos = g.getAttribute("position"), color = g.getAttribute("color");
        if (!parent.visible) {
          positions.array.fill(0, start * 3, (start + pos.count) * 3);
          continue;
        }
        for (let i = 0; i < pos.count; i++) {
          p.fromBufferAttribute(pos, i).applyMatrix4(parent.matrixWorld);
          positions.setXYZ(start + i, p.x, p.y, p.z);
          this.rgba.setXYZW(
            start + i,
            color.getX(i) * tint.r,
            color.getY(i) * tint.g,
            color.getZ(i) * tint.b,
            color.getW(i) * opacity
          );
        }
        this.rgba.addUpdateRange(start * 4, pos.count * 4);
      }
      this.rgba.needsUpdate = true;
      positions.needsUpdate = true;
    }
  };

  // src/lte/eventClass/alien-pickup/occlusion.json
  var occlusion_default = {
    dish: "ooooooooooooooooooooooooooooooooooooooookinooooooooooooomRZfjjlmmmmlmmmmmmmmlcOjeghBfhihhhihigggha\\djklBmlmmmmllllmll`\\ijklfllmmmmlllmmklkkljjkjkjkjkkklkllkkihjiikjjkkkkkjkjkjkjihimmooooooooooooooonnnnnoooooooooooooooooooooooooooooooooooooooooooooooooooooonooonnooonoonoooonoonnnolllllllllklllllkklklBBBBBBBBBBBBBBBBBBBB[EYHE[GXEESTNNLLllkkhhjj]B[BB^B[BBXXRRBBmlmkBBBB[FYHF\\HYEGUSNNLLmnlmihjj]B\\BB]B[BBXXRRBBnnlnBBBB[E[HE[GYDFTSONLLnnmmihjj_B]BB^B\\BBXYRTBBooonBBBB\\FZIF\\HZEFTSNNLLnnmmihjj^B]BB^B]BBYXSTBBoonnBBBB[GZIF\\HZGETTOOLKnnmmihjj^B\\BB_B\\BBXXSTBBooonBBBB\\EZHE\\GZEETSNNKLnmmmihjj^B\\BB_B]BBXYSTBBooooBBBB\\FZIF\\HZEFRSMOLMnnmmihjj^B]BB^B]BBXYSSBBoonnBBBB[GZIF\\HZGFRTMOMLnnmmihjj^B\\BB_B\\BBXXTSBBooonBBBB[EXHE\\HZFESTNOKLnnmmihjj^B[BB^B]BBYWSSBBooonBBBBZFSIF\\HZEGSSKFKLmljeihjj[BVBB^B]BBWWNJBBmmkhBBBB[GYIF[HTGFSRDGMLklbgihjj^B\\BB]BWBBXWHKBBlldgBBBBEEEEEEEEEEEEEBBBBBBBBBBBBBeeedefeeeeeeejjjkjjkkjjlkjdddccccdcddddkkkkkkkkkkkkkmmmmmmmmmmmmmnnnnnnnnnnnnngiBBgiBBjkikBBBBhhBBhiBBaejnooomidKUelnonkbRKScknoolfUegjmnnnmkglllllllllloooooooooooooooooooooooooooonBnooonBnooonBBBnooBSBnohhBBBhhhBXBhhXXBBBYYXBBBWXBBBBBBBBBBBBBBBBBBBBBBBBBB^QTLT]JVBITSBBOOookmgfhg`B`BBWBWBBXYVVBBooooBBBBnchBmomBlKknonnScnklkiiimjfYOflfcIUWmh`Xjjihgfghj`ZZkogOBIeokd]\\homlijkl_nonbdDion^ZB]nocFZ\\aeb\\gYZg[_`ULdPB]MV_QBLNOLKJZZWhj[__oonmnnknoooooooooooooooomBBlooooaJiooonkehmooBBBBhfnnNBOBgBgBnBnBBoBohgBBnnB_ooooBFBBnnigkkJB`^BBWadmoooobBj]nogPfhQVXRONagjlnmonooonnmlb]bZ^KB`Tficgieljoonnkjk[O\\Y`W_BVhlBV]Cd[jB_mbTjBIC^_lmkheBBoomjjN[hnomjb`efllBBBBBOBRBaBbBnBkhBhBfeBBS_B\\VY_aUMBMkkEBJDBBfjDBGVb`giijkflikjRN]XK[^gZYZbYTnnnnooooda[[heZaH`ccdeGOoono^kWhTKXZkkb^ChBchBBHnnBBNBBLPRBBll_\\olFDjooomYGhoonmkjklnooon^fooogBfnoonmm",
    receiver: "oooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooonnoooooooooooooonnnnnnnnnnnnnnnnnnoooonnnnnnnnnnnnnnoonnnnnnnnnnnnnnnnnnnnnnnnnnllllllllllllllmlllmlllmlllllllllBdddBcedBcedBddeBedeBecdBddeBeddFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFHHHHHHHHHHHHHHHHEDDDDDDDDCDDDDDC^^^^^^^^^^^^^^^^ddddddddddddddddllllllllkllllkkkZZZXYZZZZZZZZZ[ZBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBooooooooonoooonoBBBBBBBBooooooooooooooooBBBBBBBBBBBBBBBB^]llnnnn]]llonnn]\\mlnnnn]]mlnnon\\]mlnnoo\\]mlnnoo^^llnnnn]]lmnnnn",
    stairs: "EBEBBEBFBBFFBBBBIKBBBBBBCBBBCCBBDDDEBBBBFGBBBBBBFEFEFFFFBBIIBBJJJKBBBBFFCCBBCCBBHGHGBBBBGHBBBBBBFFFFFFFFBBJKBBJJKKBBBBJJDDBBDDBBIIIIBBBBGHBBBBBBFFFFFFFFBBKLBBHIKKBBBBKJDDBBDDBBIIIIBBBBGHBBBBBBFFEEFFEEBBKLBBDEJKBBBBJIDDBBDDBBJJJJBBBBGGBBBBBBEEBBEEBBBBKKBBBBHHBBBBEEDDBBCCBBIIIIBBBBEEBBBBBBBCffCBfgBBHHeeonBBVVBBdcCCBBBBBBGGGGBBBBBBBBBBBBBgBoooooBBBBmBoonjooooooBiKfoooooonBbQ`RoBnmoooockbhVBBBnnSWEIPTLOLOnmmg\\aYBBBBBLWPUBBBBJLJL]YBBihKBBBBBBB`fBBBBBBLOBBEDggBBBBBB[^[^DEDFQTBBBBBBoooofBoBBBBBBmoojooooooooooojBfMooBoQaP_BonoooooBVBBkbhannWSHERONKOKlnflBBBBa\\BYSPTQBBBBKIKIY^BBBBBBhiBKBBebBBBBBBNKBBDEBBBBfgBB^Z^ZEDEDTPBBBBBBBBmkBBkm^^BBooooBBooBBccg[[B[gB[ooooVVBBooooXYBBBLBXLBZCBBBBBBXXIIFFkkooB`B`_B_B[[BBFGXYIIIIoooo",
    bus: "looooooookgnoooooongnoooooooonmoooooooolnooooooooonoooooooonooknoonkoonmoooooomnonBlonlBnonBooooonBn]nhmoomhn[^noooooon]okifa`ghjoonnooooomnmBBLQPKBBmnooooooooknBBBIHBBBooonnnnmojJnbBFKIEBaooomBjkBnononf\\LB\\loooolBiiBkoooooonnooooomBBdbBBmooooooooooonBBajk_BBoooooooooooonjkllkhnnooooooooooooooooooooooooooooooooooooooooBBBBCDCBBBBDCBBBBlBBKJBGY]XFBHJBBlnnkjMBBmmnBBBjmmnoognBBBnonBBQfonooodnBBBoonBBB\\ooooodmomkooonmo_oooonfoooSlBmoongnooBBBBmonnmooonBBBBBBBBBBBoonBBBBBBBGKKSBRnBnnBoBBBnmlnnnooooooooojdanienkinllnnfHIKQBSmBooBoBBBmlmnnnoooooooookbfghnjknmmnmngnldekoookdeloonihloookhhnomBBBDhkiFBBBnn]IIMikiNIL_noooooooooooooooooooooooooooooommmooooooooooooCGCBBBeBLGBBBBBDO^bgYRNXBBWIEN_bga\\B\\ZB[]dfBBRZb`^[agga[Y_f]bff`UQT`cBBBBBeBLGJBBe`]^`cgYRNQXBfb^_`cha\\B\\`BbghfBBRUdfhffhga[Zah_fhf`UQUadBBBBBeBLGKBBfa^^`cgYRNQXBgc__`cha\\B\\aBbghfBBRUdfhffhga[Zah_fhf`UQUadBBBBBeBLGKBBfa^^_bgXRNQXBgc__`bha\\B\\aBbghfBBRUdfhffhga[Zah_fhf`UQUadBBBBBBBHGKBBfa^]YY\\RNMQWBgc_^ZZ]YWB\\aBbggbBBRUcfhedb`]YYaf_ff`ZQPU_lmnoooonm`fiBmmnoooonmjijBmnnoooonlBgmBBmlnonmBBmnnnoonnlmomnnnnnlkolmnoonkjf`hkBmmnoonmkjjklBmnnoonnlkBgmBBmlmnklBBmnnnonnmmmomnnnnlmmolmnoonkki`hkBmmnoonmlkkklBmnnoonnmlBgmBBmlmnmnBBmnnnonnnmnomnnnomnnolmnoonkki`gjBmmnoonmllkklBmnnoonnmlBgmBBmlmnmmBBmnnnonnnmmomnnnomnmonnnoonkki`giBnnnoonmlljjjBnnnoonnmlBhmBBmlmnmmBBnnnnonnnlmononnommlooooobbbbBWBWBRBRCTDRTDRDnmijHHKKnnnnWBWB]bDWb]YD^`]_Z[[\\BBBBPTOSoooooooocbaa^\\^\\XeTfQSPSoooooooonmnnnmmooonnnoBjjjkkkkkkjjjOVajnooomg`TBBGBSWYZSBEBmmmmnoooonlmoonnooonoooonnnoonnnnnmnoooooooooooooooooooooooonmnnnmmooonnnoBjjjjkkkkkjjjOU`gmoooniaUBBEBSWYZRBHBmmmnooooomlmoonnooonoooonnnoonnnnnmnoooooooooooooooooooooooonoooooonknoooomjOgoolBLYgaPDCEWgccccccccHOImBoeH[fSinoX[BBBBBBBBhhhhhhhhBBBnoojBBBBnoohB________HHHHHHHHjR_QYnnjhQe_BnohDDDDDDDDnnnlmnnonnnnonBkkjkjjjjjkkkoomjaUOU`fnoYXTBHBBBDBTXoonmllllmnooooooonooonnnnomnnmnnoonnoooooooooooooooooooooooonnnmmnnonnnnooBkkjkkjjjjkkkoolg_TOVbinoYXTBFBBBGBTXoonnmmlllnooooooonooonnnnomnnnnnnonnoooooooooooooooooooooooooooonoooooomklnolonfPYLBBBJ[fh^HddddddddGfoBlHPG[ZoojSg[BBBBBBBBiiiiiiiiBkoomBBBBiookBBB^^^^^^^^HHHHHHHHjomWR`RjionB^eQiDDDDDDDD",
    pod: "ooooooooooooooooooooooooonnooonnlooooooolBWnonWBkooooooojSRnomNQhnonBmoniUFlomHVhomhbinoiTEkokJUTBNZ^YNBSWXmomWXPaLX]YKaQT_nom\\UQ`NV\\VPbQRanonbQHihKSKiiHJfnonfInoolBkoonnnoooonijBBBBBiimonlonmBBBBBBBBBBBBBBBBBBQRBBBBBBBBBRRBBBHHIFCBJMLBCFIJEBBLPQQSY``_XTRPRPBBkilmnonmnnnmkkkBBnjnnooooooondmmBBnhooooooooooVooBBlhnoonooooonaolBBnioooPnoooonbonBoomoooiooooooooonlnooooooooooooonlQdjmnnnnnnnnnlkdQ`abfhkiljgcaaabchjllkifcbb\\\\]`ceegfc_]\\^^_efgfhdd_^_ooooooooooooooonnnnnnoooooooooggglllooooooooonnnnnnnnnnHBkoooolBH]VdoBBocV]FBmoooomBFoooooooooonnnnnnnnBBooooBBBBooooBBllllllllkkkkkkkkBBooooBBBBooooBBjjjjjjjjabWW]]MLkkkkiBjBcfU^fc\\UBBBBBBBBBBmlkklmkjjlooooooooooooooooooookijmoooooonmUGYjoooooonh_kBcnooooonc[jB`mooooooe]jBbnoooooneBiBdnoooooncWY[kooooooogXX_mooooooneUTbnooooooneLLcnoooooonh_`imoooooomiiilmnoooonnkmmmmnnooonnmP[KQZPQPee[WPOEDhelinnkkV^SW]UVRhha`DDHIBBBBoollooomjjlnoooooonhUHYjoooooonaBk]dnoooooodBj`bnoooooncBi]enooooom`BiBfooooooom_WYcnoooooom_WXfnoooooomaUUfnoooooonfKJenooooonni`_imnooonnnkhhjmnnnnnnmmlllmnnnZOQLR[PR[XdeFEPPnnjkehjl^TVRV^SWaaggHHDDookkBBBB",
    train: "mnoooooonnnkkkmmBBoooooBBBBBBBBBBooooooooUjBBBhBoomooonoojlBBBikijBBhBBikkBd`cBhBBBBBBBBBBBBOBBBXZYZoomng[e\\WTXTooooooooTT^^ijmnBBBBljljlmoomlnnBBabooooVBUBoooodBmjBdjm[\\]\\oooobT`TjgjgooooooooXYWXooook`jaEBCBooooooooBBBBBBBBBBBBBPBBBBBdBBBBBBQBBBBBca`BVSBX[abBBVSB]\\Z[adb][]d\\`ddbZVVaBBBBBBBBBBBBBbBBBBBdBBBBBBbBBBBBca`B_aBbcccBBWZBda\\\\aeb^]beaeedbZWZbBBBBBBBBBBBBBcBBBBBZBBBBBBbBBBBBZZ[B_aBbcb`BBWZBca[[]`_]]bdadd`]VVYalmnoooonmnmmBmmnoooonnlnmBmnnoooonnBnmBBmlnonnBBmnnnoonnmnonnnnononolmnoonllmnmmBmmnoonnmnlnmBmnnoonnmmBnmBBmlnnnnBBmnnnoonnmnonnnnononomnnoonllmnnmBmnnoonnmnlnnBnnnoonnmmBnnBBmlnnnnBBnnnnoonnmnonnnnononoBCCBBCCCBCCBBBCBBBBghdBBBBBBBBBBBoiooojooUcBBBaBBnoooooooBgBBBiTBBkjBkmBBBBBCBBBBBDJBKEBBBBBCBBBabOQZ[Y[\\c\\cTSUSooooooooKKTSVV[\\BBBBgbgclloollnnccllBBabGRGRooooBFjjEBiiQPTT[[\\\\WMUMb^b^oooooonocbabYZYZ_k^kBBBBooooooooBBBBBBBBBBBBBHBBBBBdBBBBBBIBBBBBca`BQLBSV`bBBUOBZYX[`da]ZZbY]cdaYUT`BBBBBBBBBBBBBbBBBBBdBBBBBBaBBBBBba`B_aBbcccBBWYBca\\\\adb^]beaeedbZWZbBBBBBBBBBBBBBcBBBBBWBBBBBBbBBBBBXXYB_aBbcb_BBWZBca[Z]_^\\]bdadd_\\UVYalmnoooonmnmmBmmnoooonnlnmBmnnoooonnBnmBBmlnonnBBmnnnoonnmnonnnnononolmnoonllmnmmBmmnoonnmnlnmBmnnoonnmmBnmBBmlnnnnBBmnnnoonnmnonnnnononomnooonllmnnmBnnnoonnmnlnnBnnnoonnmmBnnBBmlnnnnBBnnnnoonnmnonnnnonono``YZ``[[ooooljljnonkoolnBBBBBBBBBBBBnBBmBBnBB^BBfBBmBBfBBMBBBBBBBBBBBBBBoooooooooooooooonBBBDDBBBnoooooooooooooooooong]BBBB\\hmoooooooooooooooooBBBBBBBBBBBBooooooooooooooooBBBBBBBBBBBBoooooooooooooooonBBGNORLFBBookoooooooooooonjBBBLSXTRLBBBnliooooooooooklhBBDOUXXTMBBBjonBBHPPBjBPPHBBnonPRIBBBIMHBBBHPQoo\\]^behiiggea_^_oooloooooooooooonoBljoooooooooodokBBmfoooooooooo^omBimooooooooooo`onkmoeoonQnoooon`ooonokoooknnooooooooooooooooooooooooooooooooooooooooooooommnonmmooooooonnonmnoooooodalonbbnooooojhnonginoooooooooooooooooooooooooooooooooooooooooooooooooooooooooBmoooooonBQMBDMMDBMQIHHT^^SIIIGGGGGGGGGG]]]]]]]]_YBooBZ_d^BklB^dFFFFFFFFooBooooB",
    hover: "oooonoooooooooooooooooooonoooooooooooooooooonnoooooooooooooooooonmoooooooooooooonnoonmoonnoooooooooohiklllljiijlkijjijkkfhikjjkkjjgihhjgjhikmnoooooonnonnnnonnnn_ejklllid_illljjklkj\\\\\\^^_^]]\\KIIHHHHIIKooooooooooooooooooooooooooooooooooooookkooooooookkooooooookkoooooooommoooooooolloooooooommoooooooolloooooooommoooooooolloooooooommoooooooolloooooooommoooooooolloooooooollooooooookkooooooonkkooooooookkXY\\_aa^\\[YYYWVUWWWVYkllmmnmlljlic_]^_cijlmljhfhkllmlgdbbcgkmBBBBGFBBBBmlhda`cgklBldBBEBamBQ`ljiijl\\T_le[N^`knalblkjjjlaloooonoooooonmkkjklnooooooooononnnnllnonnnnnoooonnmllmmnnnmmmihBBBBBegdBBBBBgimVUWBBBW[XBBBWWYnoofjBBBmolBBBgnnnmm]WBBBoooBBBInnmBlaBcnaooonmbBjkBBf[Bamgoooom`B`]BBBBBBonoooonBBBBBJZYBBBoBhoBBBBBnnnonBooBoooooomjinnBoninnBnnVIZ]BBCfBoBBoBBBnnoBooBooooooookjkBmnhnoBnmnnXnnmBmoonnBlnnnnmBnoonnBmnnmjfBgkkjgBfklmkhBikkkhBilmooooooooooooooonnnooolmnikllnmnnnnnnooonnnoooLWICicXBb]SBBBBBB\\OQoojjLWICWFBGZZBBBBBBbcUUooijIWGBVJEKZZBBBBBBccVUooijB^DBVKFL[[BBBBBB`XTSooijmokmBBBBCZJSBIBRBBBDjBj]ULDIchBYUBb\\BBBBooii\\BQOULDIFXGBBB[[BBBBooihcbUUVICHJWKEBB[[BBBBooihccVV^BBDKWKEBB[\\BBBBooihW_TUonmlBBBBJRB[BPBIBj]iBBCBSBIB^^PRoefl_c_dX]KRX^LS]mokWBBBXkoo^BBBooJKmmZZoooocbcbnnONnnZ[abSRQUBBhhii`\\b^_`SU]YLHaaRTXNNBffefeaa]UZEMbaVVZONBZ_BTgffgBBbeaaVVQSBBoooooohgmnnhKKTVVKBBBBBBoooooomnlgjmSXPFISBBBBBBnooooooonmia[^ek[emoooooonbBBBV[BZkoooooombBBBURchlmmnnnmkcUNQZ_efhfBdBdBbBbccbdY[YZWYVZVZVZZ\\Y\\acaceedeccdcbbbbmlklBBBBBlBlYBZBBbB^eB`BmmmkBBBBBlBlZCYCBcB_aB`BnmlmBBBBBjBkZBYDBcB_\\B[Bd]d\\BBBBBdBgYCZBBcB_MBLBhhhhhhhhTW\\PDCBTYZ^_``]Ynnnnnnnnooooooonmke^[ajnoooooolbZ]TBBDenoooooom[BQXBBBammnnnmmljeaZPMUdjhijgBcBaB_B`ceegY[YZWYVZV[WZZ\\Y\\acaceddeccdcbbbbmlklBBBBBkBlYBZBBcB`dB^BkjkhBBBBBiBiZBYBBcB_ZBYBa`_^BBBBBcBeZBYBBaB]VBUBYTXSBBBBB_B`YBZBB\\BYNBLBhhhhhhhhTY^QDCBTY[^_`_[Ynnnnnnnn",
    shelter: "ooooooooooooooooooooooooooooooooBoooooookomklkmoBoooooooonmkkkmnooooooooooooooooooooooooooooooookBjaBjblBBedlla_ooooFFDDkjcbkjcb]]BBBBBBBBBBBBBBmmiimlihdeY[CCBBBBBBeeBBoooooooonooooooooooooooo``BBb`BBnnnnBBBBUUBBcbBBb`BB``BBnnnnBBBBdcBBUUBBNOBBPPBBnnnmBBBBooooooooOOBBOOBBkkkkBBBBooooooooOOBBOOBBllkkBBBBooooooooOOBBOOBBllkkBBBBooooooooOOBBOOBBllkkBBBBooooooooPPBBOOBBmmllBBBBooooooooBldmkBlccbBBhhklEECCoooo_fBBf^BBooooBBBBBCDDllBBf^BB_fBBooooBBBBlmBBBCDDOOOOOOOOace__eca[X[T\\hc[BBBBBBBBBBBBBBBBbWBZbigbCBBBCBBCBBBBBBBBOOOOOOOO]de__ec]UW[T\\hcUBBBBBBBBBBBBBBBB\\VBZbif\\DBBBCBBDBBBBBBBBNNNNNNNN]deabec]UW[W_gcUBBBBBBBBBBBBBBBB\\VB_fif\\DBBBBBBDBBBBBBBBNLBBBBBBDDEEooooLNBBBBBBLNBBBBBBEEDEooooBBBBMLBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBLNBBDDEDooooMLBBBBBBBBBBNLBBEDDCooooBBBBLMBBBBBBBBBBBBBBBBBBBBBBBBBB",
    platform: "ooooooooooooooooooooooooooooooooBoooooookomklkmoBoooooooonmkkkmnooooooooooooooooooooooooooooooookBjaBjblBBedlla_ooooFFDDkjcbkjcb]^BBBBBBBBBBBBBBmmiimliheeY[CCBBBBBBfeBBoooooooonooooooooooooooo``BBb`BBnnnnBBBBUUBBcbBBb`BB``BBnnnnBBBBdcBBUUBBNOBBPPBBnnnmBBBBooooooooOOBBOOBBllkkBBBBooooooooOOBBOOBBllkkBBBBooooooooOOBBOOBBllkkBBBBooooooooOOBBOOBBllkkBBBBooooooooOOBBOOBBllkkBBBBooooooooOOBBOOBBllkkBBBBooooooooPPBBNOBBmnmmBBBBooooooooBldmkBlccbBBhhklEECCoooo_fBBf^BBooooBBBBBCDDllBBf^BB_fBBooooBBBBlmBBBCDDNLBBBBBBDDEEooooLNBBBBBBLNBBBBBBEEDEooooBBBBMLBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBLNBBDDEDooooMLBBBBBBBBBBNLBBEDDCooooBBBBLMBBBBBBBBBBBBBBBBBBBBBBBBBB",
    hangar: "ooooooooooooooomkoooooooooooooonjSfBYWZZ[\\\\[[ZYYVXOooooooooooooooneNoooooooooooooomaRaXXWXYXXYZWWWVUKRdTVTXXZYZXXWVXUORnooooooooooooombRmmoooooooooooomaB_WXWXYXXYZWWWVUKQcTVTXXZYZXXWVXUONmmoooooooooooombPa^loooooooooooneUTKUWXYXXYZWWWVVO\\^OUTXXZYZXXWVXUPT[]mooooooooooonhb_hmoooooooooooonmUVXWXYXXYZWWWVVRcZOTTXXZYZXXWVXVV`_inoooooooooooonnaooooooooooooooon_^ceeddddddbbbbcd`oooooooooooooonooooooooooooooooonBoooooooooooooooBBooonomgefmoooooBBonnnmSBCBQmnnnoBBonnnmTBBBTmnnnnBBonnnmaBBBcnnnnnBBonnnngBBBgnnnnnBBnnnnnnnnnnnnnnnBkoooooooooooooooloommNPIMB\\B[BTBYBbB]gBfBoonmQOPPB\\B\\BYBTBgBgcB^BeciBb`GBmLTBNamSPOTX\\\\XVol`XQjolYHXZnl^Vjhjiffgim`Z[komQBHeome\\\\fomkjjjl^kooccBaoo`ZBVjncEWZ_b`[g[Yil`aUJekF_MUaXFMNOLLIZ]WhbX\\^nook]KQenoome\\_hmnnmkihjlBBLQOVjbHRSPOchc\\QHSBBBBOFPCBBNBNBMBjBhBBOBQLMBBJBB`BBBBBGBBBBifIKBBBFBBBBdhHKGIcBi]BBhPKJMVXPONCB[]FVX]ooooklkbBKQVKB`VP[IGfcihjlgkljIZBCOPW]BPchBB^Cd\\RBKVbTBBGBJJmmnj[BBnool`H[gnnmh_^ejnnBBBBBLBQBaBdBnBkgBhBeeBUUcBhVY__kbBkoonjIBgBfkbgGWcigiikoooonnon^Xi[agjlZbZcnnnnooooonnlifhcVaeldiJUoooocjWgook[mkd]noBdilBTooooRBBLooiBnn`^oooolllmVmWmoooo`nannancBBBBOOLLBBBBBBBBJHNLHILNBBefBBWWBDBDmmmmBHKMGBOKBBobBBooBBBBooooBBnoBBQeoUoUoooojXoocc[IooooBbBabFcVFaVcTUooooooooooBBY_bFcWTb`eVTooooooooooBBbc",
    jetty: "BBBBBBBBBBBBNNNNBBBBBBBBFFBBFGBBjhihCBCBNKBBMNBBolb_fnoo`_RKQ^``okYS^loooonnnoooooooooooc^enooolUKP]`a`_\\R\\loookonnoooooooooooooooolb^en```_SLP]oonjZS]loooonnooooooooooenooolb_P]````SK\\knoojZSnooooonnooooooooZ^Y\\ZXYWnnooBBBBooooooooZ^Y\\][\\YooooBBBBooooooooZ^Y\\][\\ZooooBBBBooooooooZ^Y\\][\\ZooooBBBBooooooooZ^Y\\][\\ZooooBBBBooooooooZ]X[][\\ZooooBBBBooooooooVYUW][\\ZnnnnBBBBnnnnoooo",
    rail: "ooooooooBBBBooooBBBBBBBBooooooooooooooooee_`ooooooooooooooooBBBBdeBBiiBBooooooooooooooooooooee``ooooooooooooBBBBiiBBedBBoooooooojjjjooooooooooooBBBBBBBBBBBBHHHHBBBBBBBBcciiccii]]]]jjjjoooooooooooooooojjjjooooooooooooBBBBBBBBBBBBHHHHBBBBBBBBcciiccii]]]]jjjjoooooooo",
    decoy: "ooooooooooooooooooonkghjBBBBBBBBoooonnBBOFSBBBBoonBooooBBBBBFamloooooooooBBBBBBBfoooooooooooBBBBBBfmnjBlnkBhonhBBBhaZflmh]chb^gmmfZbhnnnnnnnnnnnnnnnnnnnoooooooooooooonoooooooooooBLmooooooonBBCBioooooooBGCBH_nojBBBBJNBNHIBBGMNMOUVNZXVSRSUVWY[[ZZZZZZZZZZZZZZBBBBBBBBBBBBBBFKJBBCBBmomBBOSQBCIMBmonBBOMCBDQVGnonBhHFBBB]YFnoohofBBBLWMBknooonjZBBBBBZknoiiiiiiiiiiiiioooooooooooooooooooBenoooondBBknnonmXBBfoooooneBBBBimoocBhmnBklnm\\BVGBDBnolholBEDBBfCQUYEKBjoooomBBBBBjBRYBFHBfnooooonnnljbBBBBBBfnoohhhhhhhhhhhhhhhhhhhDDDDDDDDDDDDDDDDDBBdklkcBBINQRPKDBkoooooom_EJNRTL]knooBoBonfBBBIRHinooooooonhSBBFLUnooooooooolbBBEBhnoooooooonmkhdeimoonnnnnnnnnnnnnnnnnlllllllllloonjBBinooookBPNBmooki\\LSSL`jkGGGGGGGGGGBBBBBBBBnonbBBBnmjaMBBBmBBBBBBBBoooooooomnleelnmBMIQODUBPPPPPPPPiiiiiilogNJlW]BEEWBBBBBBjjjjjjmojBBm`gYBB`BBBBBBeeeeeefolFFfdolIHdbbbbbbHHHHHHHHHHBJJB\\WIBBBhUBPTXkonhBBBBBBBBBBBBBBBBBBBBBBBBBBBBfYNN^ijfomklnoooooooooooPPPPPPPPPPZ\\YRGBbBOZLUM\\lnondLBBBBBBBBBBBBBBBBBBBBBBBBBBBBULWfkldUmkloooomoooooooollllllllllBanolddd]BQKdiBNOGBQECBBGQNBGEEEEEEEEEEEllllllllBknlQBBBBPcHBBBBBBBBBBBBoooooooodgnkghhdROBBBBFRBBBBBBBBeeeeeeCnnBRCC[cBECCCCCCChhhhhh[nnBB[KefBBKBBBBBBeeeeeeBooBEBBooBHB______IIIIIIIIIIBBBBJUBBGBbdghXTPBTbBBBBBBBBBBBBBBBBBBBBBBBBBBBB`bd]NNX`ooonllnoooooooooMMMMMMMMMMXMBbBHSY\\XJdnook[MTJBBBBBBBBBBBBBBBBBBBBBBBBBBBBTdlkfXLTmoooomlmoooooooo",
    saucer: "oooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooonnnnnnnnnnnnnnmmnoonnnnnnnnnnnnnnnnnnnnnoonnkkkllllkkllmlllklmlmlklmmmmmllmmmmmllmmnmnmlmmnnnnmmmnoooonnonnnnmmmnnnnnnnnnnmmmmnoonnnBB^oolBBBBnomBBBBlno_BBB`nomBBBBmonBBBBlnn_BmnoooonmnooooonnnoooonmnnooonmmoooonnnooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooonnnnnnooooohhhiiiihiiiifghiighhiihhiighhiihhhhihghhiihgllllllllllllllllllllllllmllmllllllllllllllllnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnmmnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnnmmmmnmmGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGGoooooooooooooooooooooooooooooooooooooooonnnoonnnoooooohggfeeddecdeeefghiBBBCFHJKJKJIJIFCBBoooooooooooooooooooooooooooooooooooooooooonooooooooooohhggeeeeeeeeefgghhBBBCFIJJIKJKJHFCBBooooooooooooooooooooooooooooooooooooooooooooooooooooooihggfeeeeeeeeeefghBBBCEHJJJJJIJIFCBBooooooooooooooooooooooooooooooooooooooooooooonnnnnnooohhhgffedddddeeffhiBBBCFIJJJJJJIHFCBBooooooooooooooooooooooooooooooooooooooooooonnnnnnoooooiihgeeedccceeeffhhBBBCFHJJJKKJJIGDBBoooooooooooooooooooooooooooooooooooooooooonnnnooooooooihgffedddceedffghhBBBCFHIJKKKIIIFDBBTTTTTTTTTTIHHHIIIIIIgccbfgggggGGHHGGHHGGkkkkkkkkkkooooooooooooooooooooooooooooooooooooooooooooooooooooooooooooBooBoooooooooooomljBBBBkmmmmmmmmmmmedaacc`aceeeeeeeeeeBBBBBBBBBBBBBBBBBBBFFFFFFFFFFFFFFFFFFFcccccccccccccccccemnoooojbBGKLKFBedoooooom^GPTUSNCdcnmnnnom]HRVVTOEcajklmmnl]FOSSQMBa]dfhjllj\\BJMNKFL]Z^acfggd]RHBBCJQZZZZZZZZZZZZZZZZZZddddddhooBBh]mlBB]BBBBBBggggggggmnnhVUhmaa`_VV^aMMMMMMMMeeeeeeeeeeeeeeeeeclnooonmcBFJLKGBc^mooooondDNSTTPF^]noonnmlbEOTVURH]]lnnmkkj`CLQSSOE]^jlljgfd]LFKMMIB^]defeb`^YRJDBBIS][[[[[[[[[[[[[[[[[bbbbbbfonBBfamlBBaBBBBBBffffffff`mnnl_S`[`aa`[T[LLLLLLLLFFFFFFHmgBRHZigEBZZZZZZZ"
  };

  // src/lte/eventClass/alien-pickup/Shapes.ts
  var Shapes = class {
    positions = [];
    normals = [];
    colors = [];
    indices = [];
    add(g, hex) {
      const tint = new Color(hex), offset = this.positions.length / 3;
      const p = g.getAttribute("position"), n = g.getAttribute("normal");
      for (let i = 0; i < p.count; i++) {
        this.positions.push(p.getX(i), p.getY(i), p.getZ(i));
        this.normals.push(n.getX(i), n.getY(i), n.getZ(i));
        this.colors.push(tint.r, tint.g, tint.b);
      }
      for (const index of g.index.array) this.indices.push(index + offset);
      g.dispose();
      return this;
    }
    box(color, x, y, z, w, h, d, roll = 0, pitch = 0) {
      return this.add(new BoxGeometry(w, h, d).rotateZ(roll).rotateX(pitch).translate(x, y, z), color);
    }
    oval(color, x, y, z, rx, ry, rz, sides = 12, pitch = 0) {
      const size = Math.max(rx, ry, rz);
      const segments2 = sides >= 16 ? Math.min(sides, 18) : Math.min(sides, size < 0.1 ? 5 : size < 0.21 ? 7 : size < 0.34 ? 9 : 14);
      return this.add(
        new SphereGeometry(1, segments2, segments2 <= 7 ? 3 : segments2 <= 10 ? 4 : 7).scale(rx, ry, rz).rotateX(pitch).translate(x, y, z),
        color
      );
    }
    /** A turned profile is listed from the bottom centre to the rim, then back across the top. */
    turn(rows, sides = 20) {
      return this.surface(
        rows.map(([height, radius, tint]) => [height, 0, radius, radius, tint]),
        sides,
        1,
        true
      );
    }
    /** Rounded coach sections along X, each with its own height, half axes and pigment. */
    coach(rows, sides = 16, exponent = 0.55) {
      return this.surface(rows, Math.min(sides, 16), exponent, false);
    }
    surface(rows, sides, exponent, vertical) {
      const points = [], faces = [];
      const curve = (n) => Math.sign(n) * Math.abs(n) ** exponent;
      const offset = this.positions.length / 3;
      for (const [j, [along, mid, h, w, tint]] of rows.entries()) {
        const c = new Color(tint);
        for (let i = 0; i < sides; i++) {
          const a = i * 2 * Math.PI / sides, u = curve(Math.sin(a)) * h, v = curve(Math.cos(a)) * w;
          if (vertical) points.push(u, along, v);
          else points.push(along, mid + u, v);
          this.colors.push(c.r, c.g, c.b);
          if (!j) continue;
          const k = (j - 1) * sides + i, l = (j - 1) * sides + (i + 1) % sides;
          if (rows[j - 1][2] || rows[j - 1][3]) {
            if (vertical) faces.push(k, l, l + sides);
            else faces.push(k, l + sides, l);
          }
          if (h || w) {
            if (vertical) faces.push(k, l + sides, k + sides);
            else faces.push(k, k + sides, l + sides);
          }
        }
      }
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(points, 3));
      g.setIndex(faces);
      g.computeVertexNormals();
      const normals = g.getAttribute("normal");
      for (let i = 0; i < normals.count; i++) this.normals.push(normals.getX(i), normals.getY(i), normals.getZ(i));
      for (const p of points) this.positions.push(p);
      for (const f of faces) this.indices.push(f + offset);
      g.dispose();
      return this;
    }
    // Smooth strips carry their pigment and baked surface normals directly into the clay batch.
    // Rows run from left to right as viewed from outside the part, bottom row first.
    strip(rows, closed = false) {
      const pos = [], indices = [];
      const stride = rows[0].length, start = this.positions.length / 3;
      for (let j = 0; j < rows.length; j++)
        for (let i = 0; i < stride; i++) {
          const [x, y, z, hex, light = 1] = rows[j][i], c = new Color(hex);
          pos.push(x, y, z);
          this.colors.push(c.r * light, c.g * light, c.b * light);
          if (!j || !closed && i + 1 === stride) continue;
          const a = (j - 1) * stride + i, b = (j - 1) * stride + (i + 1) % stride;
          indices.push(a, b, a + stride, b, b + stride, a + stride);
        }
      const geo = new BufferGeometry();
      geo.setAttribute("position", new Float32BufferAttribute(pos, 3));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      for (const p of pos) this.positions.push(p);
      for (const n of geo.getAttribute("normal").array) this.normals.push(n);
      for (const f of indices) this.indices.push(f + start);
      geo.dispose();
      return this;
    }
    // A rounded rectangle swept along Y. The last column controls the length of the nose fillet.
    shell(rows, steps = 4) {
      return this.strip(
        rows.map(([y, tail, nose, w, r, c, front = r]) => {
          const ring = [];
          for (let q = 0; q < 4; q++)
            for (let i = 0; i <= steps; i++) {
              const a = (q + i / steps) * Math.PI * 0.5;
              const x = q < 2 ? nose - front : tail + r, z = q === 0 || q === 3 ? w - r : r - w;
              ring.push([x + Math.sin(a) * (q < 2 ? front : r), y, z + Math.cos(a) * r, c]);
            }
          return ring;
        }),
        true
      );
    }
    // Passenger silhouettes and inset window bevels are flat relief. No seating meshes or glass layers.
    relief(x, y, z, w, h, c, n = 10, exponent = 1) {
      const start = this.positions.length / 3;
      const f = (v) => Math.sign(v) * Math.abs(v) ** exponent;
      for (let i = 0; i <= n; i++) {
        const a = i * 2 * Math.PI / n, u = i === n ? 0 : f(Math.cos(a)), v = i === n ? 0 : f(Math.sin(a));
        const shade = 0.8 + v * 0.32, tint = new Color(c);
        this.positions.push(x + u * w, y + v * h, z);
        this.normals.push(u * 0.38, v * 0.36, 0.91);
        this.colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
        if (i < n) this.indices.push(start + n, start + i, start + (i + 1) % n);
      }
      return this;
    }
    mount(part, x, y, z, yaw = 0, pitch = 0, roll = 0) {
      const pose = new Matrix4().makeRotationY(yaw).multiply(new Matrix4().makeRotationX(pitch)).multiply(new Matrix4().makeRotationZ(roll)).setPosition(x, y, z);
      const v = new Vector3(), start = this.positions.length / 3;
      for (let i = 0; i < part.positions.length; i += 3) {
        v.fromArray(part.positions, i).applyMatrix4(pose);
        this.positions.push(v.x, v.y, v.z);
        v.fromArray(part.normals, i).transformDirection(pose);
        this.normals.push(v.x, v.y, v.z);
        this.colors.push(part.colors[i], part.colors[i + 1], part.colors[i + 2]);
      }
      for (const index of part.indices) this.indices.push(start + index);
      return this;
    }
    // The authoring tool reads this before applying the baked occlusion.
    surfaceData() {
      return { positions: this.positions, normals: this.normals, indices: this.indices };
    }
    part(scene, gloss = true, model) {
      const bake = model && occlusion_default[model];
      const ready = bake && bake.length * 3 === this.positions.length;
      if (gloss)
        for (let i = 0; i < this.normals.length; i += 3) {
          const x = this.normals[i], y = this.normals[i + 1], z = this.normals[i + 2];
          const key = Math.max(0, 0.42 * x + 0.8 * y - 0.43 * z) ** 22;
          const rim = Math.max(0, -0.68 * x + 0.57 * y + 0.46 * z) ** 19;
          const ao = ready ? (bake.charCodeAt(i / 3) - 48) / 63 : 1;
          const shade = (0.702 + 0.209 * y + 0.028 * x) * ao;
          const highlight = Math.max(0, 0.73 * y - 0.681 * z) ** 27;
          if (this.colors[i + 1] > 0.82 && this.colors[i + 2] < 0.55 && this.colors[i] > 0.47) {
            this.colors[i] *= 2.15;
            this.colors[i + 1] *= 1.6;
            continue;
          }
          const clearcoat = this.colors[i + 2] > this.colors[i] * 1.6 ? 0.09 : 0.37;
          this.colors[i] = this.colors[i] * shade + (clearcoat * key + 0.22 * rim + 0.197 * highlight) * ao;
          this.colors[i + 1] = this.colors[i + 1] * (shade + 0.01) + (clearcoat * 0.76 * key + 0.17 * rim + 0.119 * highlight) * ao;
          this.colors[i + 2] = this.colors[i + 2] * (shade + 0.09) + (clearcoat * key + 0.38 * rim + 0.137 * highlight + 0.016 * (1 - y)) * ao;
        }
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
      g.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
      g.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
      g.setIndex(this.indices);
      return scene.clay(g, scene.paint(gloss ? 0.51 : 0.84));
    }
  };

  // src/lte/eventClass/alien-pickup/Airfield.ts
  var mint = 6536625;
  var ivory = 16184046;
  var stone = 12171198;
  var glass = 4346730;
  var coral = 16738384;
  function verge(scene, pools) {
    const s = new Shapes();
    const vergeX = 6.38;
    const lights = (side) => side > 0 ? [4.4, 15, 22, 36, 42, 54] : [5.5, 11.5, 25, 31, 45, 51];
    for (const side of [-1, 1]) {
      for (const z of lights(side)) {
        const x = side * vergeX;
        s.mount(
          new Shapes().turn(
            [
              [0, 0.209, 6773622],
              [0.09, 0.186, 7562363],
              [0.133, 0.147, 16759892],
              [0.265, 0.113, 16773776],
              [0.308, 0, 16773776]
            ],
            7
          ),
          x,
          0,
          z
        );
      }
      for (const depth of side < 0 ? [13.4, 42.9] : [18.9, 38.8]) {
        const x = side * 6.56;
        const rock = 10455453, shadow = 8878225;
        s.oval(rock, x, 0.15, depth, 0.46, 0.33, 0.43, 6).oval(shadow, x - 0.46, 0.09, depth + 0.31, 0.28, 0.19, 0.25, 5).oval(rock, x + 0.35, 0.08, depth + 0.37, 0.22, 0.16, 0.19, 5);
        if (depth !== 42.9) {
          const cactus = 7959431;
          s.oval(cactus, x, 0.67, depth, 0.148, 0.86, 0.15, 8).oval(cactus, x - 0.3, 0.86, depth, 0.105, 0.33, 0.101, 8).oval(cactus, x - 0.17, 0.65, depth, 0.198, 0.098, 0.096, 8).oval(cactus, x + 0.26, 0.69, depth, 0.094, 0.243, 0.09, 8).oval(cactus, x + 0.16, 0.54, depth, 0.17, 0.097, 0.09, 8);
        }
      }
    }
    const part = s.part(scene);
    part.name = "Airfield verge";
    for (const side of [-1, 1]) {
      for (const z of lights(side)) {
        pools.add(part, side * vergeX, 0.047, z, 1.37, 16750145, 0.38, 1.28);
        pools.add(part, side * vergeX, 0.31, z, 0.53, 16750394);
      }
    }
    part.rotation.y = Math.atan2(scene.approachAxis.x, scene.approachAxis.z);
    return part;
  }
  var trim = 14992560;
  var rubber = 3288648;
  var gold = 16749372;
  var lamp = 16773019;
  function stairs() {
    const s = new Shapes();
    for (let i = 0; i < 7; i++) {
      const y = -0.2 * (i + 1), z = -1.28 + (i + 0.5) * 2.4 / 7;
      s.box(
        [13019815, 11769758, 10126480, 8876930, 7627125, 6508649, 5391452][i],
        0,
        y - 0.109,
        z,
        2.344,
        0.218,
        0.345
      ).box(5325655, 0, y + 4e-3, z + 0.139, 2.303, 9e-3, 0.033);
    }
    for (const side of [-1, 1]) {
      const x = side * 1.222;
      s.box(11174803, x, -0.651, 0, 0.206, 1.704, 2.62).box(16638157, x, 0.215, 0, 0.228, 0.087, 2.624).box(4994378, side * 0.997, -0.364, -0.178, 0.076, 0.09, 2.287, 0, 0.538).box(5456727, side * 0.997, -0.552, -0.178, 0.054, 0.049, 2.287, 0, 0.538).box(4994891, side * 0.997, -0.117, -0.93, 0.053, 0.455, 0.056).box(4994891, side * 0.997, -0.99, 0.641, 0.05, 0.424, 0.055);
    }
    return s.box(12886187, 0, -0.741, 1.21, 2.25, 1.983, 0.2).box(16372165, 0, 0.257, 1.23, 2.427, 0.067, 0.212).box(11834264, 0, -0.11, -1.254, 2.368, 0.207, 0.166).box(16108726, 0, 0.014, -1.26, 2.453, 0.027, 0.186);
  }
  function outcrop() {
    const s = new Shapes();
    for (const [x, z, k] of [
      [-0.28, 0.12, 0.35],
      [0.339, 0.07, 0.226],
      [0.164, 0.4, 0.138],
      [-0.476, 0.508, 0.092],
      [0.45, 0.344, 0.073]
    ]) {
      s.mount(
        new Shapes().turn(
          [
            [-0.014, k, 6836588],
            [0.322 * k, 1.078 * k, 9988220],
            [k, 0.642 * k, 12486035],
            [k * 1.113, 0, 11893127]
          ],
          6
        ),
        x,
        0,
        z,
        5.4 * x,
        0.127
      );
    }
    const cactus = 5595237;
    s.turn(
      [
        [0, 0.133, 4667726],
        [1.23, 0.135, cactus],
        [1.313, 0.092, 6911090],
        [1.346, 0, 9146498]
      ],
      8
    );
    for (const sign of [-1, 1]) {
      const y = sign < 0 ? 0.765 : 0.51;
      s.mount(
        new Shapes().turn(
          [
            [0, 0.091, cactus],
            [0.308, 0.089, cactus],
            [0.395, 0, 8486775]
          ],
          7
        ),
        sign * 0.287,
        y,
        0
      ).box(cactus, sign * 0.167, y, 0, 0.356, 0.144, 0.164, 0.26 * sign);
      for (let j = -2; j <= 2; j++)
        s.box(7824225, sign * 0.623 + j * 0.034, 0.123, 0.384, 0.057, 0.282, 0.081, -0.58 * j, j * 0.285);
    }
    return s;
  }
  function dish() {
    const s = new Shapes().turn([
      [0, 0, stone],
      [0, 1.18, 8746892],
      [0.13, 1.18, 13284279],
      [0.29, 1.09, ivory],
      [0.31, 1.03, stone],
      [0.38, 1.022, 12164780],
      [0.84, 1.01, 15716028],
      [0.91, 1.01, 11899806],
      [0.965, 1.07, stone],
      [1, 1.1, ivory],
      [1.09, 1.08, ivory],
      [1.12, 1.02, 13154767],
      [1.124, 0.99, 8679558],
      [1.124, 0.981, 15453115],
      [1.124, 0.67, stone],
      [1.12, 0, glass]
    ]);
    for (let i = 0; i < 12; i++) {
      if (i === 2) continue;
      s.mount(
        new Shapes().box(14130290, 0, 0, 1.016, 0.215, 0.271, 0.046).box(lamp, 0, 0, 1.049, 0.15, 0.226, 0.039),
        0,
        0.606,
        0,
        i * Math.PI / 6
      );
    }
    s.oval(rubber, 0, 1.13, 0, 0.54, 0.08, 0.54).box(9403276, 0, 1.39, 0, 0.516, 0.54, 0.49).mount(
      new Shapes().turn(
        [
          [-0.38, 0.148, glass],
          [-0.362, 0.184, rubber],
          [0.363, 0.184, rubber],
          [0.394, 0.146, stone],
          [0.398, 0, 8023431]
        ],
        10
      ),
      0,
      1.564,
      0,
      0,
      Math.PI / 2
    ).oval(rubber, 0, 1.59, 0, 0.46, 0.24, 0.26);
    s.mount(
      new Shapes().box(4469318, 0, -0.047, 1.022, 0.289, 0.483, 0.055).box(lamp, 0.104, 0, 1.064, 0.033, 0.044, 0.033),
      0,
      0.608,
      0,
      Math.PI / 3
    );
    return s;
  }
  function receiver() {
    const antenna = new Shapes().turn(
      [
        [-0.12, 0, glass],
        [-0.08, 0.35, stone],
        [0.07, 0.64, 13144232],
        [0.27, 0.93, ivory],
        [0.53, 1.304, ivory],
        [0.595, 1.339, 16764621],
        [0.622, 1.319, 16772832],
        [0.619, 1.294, 16755337],
        [0.55, 1.236, 16749175],
        [0.348, 0.91, 16741206],
        [0.18, 0.64, 15555664],
        [0.089, 0.35, 12206408],
        [0.082, 0, 8862537]
      ],
      32
    ).turn(
      [
        [0.088, 0, rubber],
        [0.09, 0.293, rubber],
        [0.17, 0.266, stone],
        [0.205, 0.24, ivory],
        [0.253, 0.211, ivory],
        [0.268, 0.071, trim],
        [1.483, 0.052, trim],
        [1.542, 0, trim]
      ],
      16
    ).oval(16737081, 0, 1.485, 0, 0.144, 0.144, 0.144).oval(lamp, 0, 1.552, 0, 0.131, 0.13, 0.129);
    for (let i = 0; i < 8; i++) {
      const seam = new Shapes().strip(
        [
          [0.31, 0.096],
          [0.64, 0.188],
          [0.91, 0.355],
          [1.236, 0.559]
        ].map(([r, y]) => [
          [8e-3, y, r, 16757144],
          [-8e-3, y, r, 16757144]
        ])
      );
      antenna.mount(seam, 0, 0, 0, i * Math.PI / 4);
    }
    return new Shapes().mount(antenna, 0, 1.79, 0, 2.349, 0.615);
  }
  function windows(s, xs, y, width, z, train = false) {
    for (const sign of [-1, 1]) {
      const panes = new Shapes();
      for (const center of xs) {
        const x = center * sign;
        panes.relief(x, y, 0, width * 0.52, 0.348, train ? gold : 4484208, 12, 0.34).relief(x, y, 9e-3, width * 0.46, 0.305, 16753747, 12, 0.37).relief(x, y + 0.065, 0.017, width * 0.444, 0.231, 16770718, 12, 0.39).relief(x - 0.047 * sign, y - 0.168, 0.026, 0.188, 0.112, 7360608, 8, 0.38).relief(x + 0.026 * sign, y - 0.037, 0.034, 0.159, 0.172, 4798544, 10).relief(x + 0.064 * sign, y - 0.22, 0.038, 0.168, 0.071, 3747400, 8, 0.64);
      }
      s.mount(panes, 0, 0, z, sign === 1 ? 0 : Math.PI);
    }
  }
  function windshield(s, levels, tint, solo = false) {
    const end = levels.length - 1;
    const point = (u, v, paint, light, offset = 0) => {
      const h = v * end, j = Math.min(end - 1, Math.floor(h));
      const mix = (k) => levels[j][k] + (levels[j + 1][k] - levels[j][k]) * (h - j);
      const a = u * Math.PI * 0.5;
      return [
        mix(1) - mix(2) * (1 - Math.cos(a)) + offset * Math.cos(a),
        mix(0) + offset * v,
        mix(3) * Math.sin(a) + offset * Math.sin(a),
        paint,
        light
      ];
    };
    s.strip(
      levels.map(
        (_, j) => Array.from({ length: 17 }, (_2, i) => {
          const u = 1 - i * 0.125, v = j / end;
          const reflection = Math.exp(-((u - 0.255) ** 2 / 0.054 + (v - 0.72) ** 2 / 0.029));
          const edge = i === 0 || i === 16 || !j || j === end;
          return point(
            u,
            v,
            edge ? tint : reflection > 0.49 ? 6327010 : Math.abs(u) > 0.69 ? 5327218 : v < 0.35 ? 3160936 : 4674955,
            edge ? 1 : 0.92 + 0.52 * v + reflection * 0.67
          );
        })
      )
    );
    function patch(cx, cy, w, h, c, offset) {
      const rows = Array.from({ length: 5 }, (_, j) => {
        const a = (j - 2) * Math.PI * 0.239;
        return [1, 0, -1].map(
          (i) => point(cx + i * w * Math.cos(a), cy + h * Math.sin(a), c, 0.88 + 0.37 * Math.sin(a) + i * 0.16, offset)
        );
      });
      s.strip(rows);
    }
    if (!solo)
      for (const sign of [-1, 1]) {
        const x = sign * 0.362;
        patch(x, 0.333, 0.225, 0.234, 3225436, 0.023);
        patch(x, 0.396, 0.151, 0.183, 4605552, 0.038);
        patch(x, 0.203, 0.187, 0.078, 3159131, 0.048);
      }
    for (const [v, w, col] of [
      [0.159, 0.031, 3554916],
      [0.086, 0.025, 7499657]
    ]) {
      s.strip([v, v + w].map((t) => Array.from({ length: 13 }, (_, i) => point(0.924 - i * 0.154, t, col, 1, 0.036))));
    }
    for (const [u, v, h, w, c] of [
      [0.255, 0.734, 0.084, 0.026, 16186367],
      [-0.614, 0.565, 0.229, 0.013, 9546733],
      [0.721, 0.516, 0.318, 0.016, 9546733]
    ]) {
      patch(u, v, w, h, c, 0.046);
    }
    return s;
  }
  function rocketBus() {
    const s = new Shapes().shell([
      [0.235, -2.09, 2.06, 0.642, 0.36, 2507339],
      [0.28, -2.21, 2.158, 0.728, 0.413, stone],
      [0.338, -2.23, 2.22, 0.771, 0.448, trim],
      [0.382, -2.227, 2.22, 0.771, 0.448, 3571315],
      [0.49, -2.22, 2.21, 0.759, 0.438, mint],
      [0.728, -2.195, 2.175, 0.74, 0.406, 7583657],
      [0.77, -2.19, 2.148, 0.735, 0.414, mint],
      [0.81, -2.18, 1.54, 0.724, 0.304, mint],
      [1.398, -2.131, 1.49, 0.724, 0.289, 7455411],
      [1.476, -2.105, 1.47, 0.714, 0.28, 4423555],
      [1.485, -2.113, 1.59, 0.72, 0.28, 11724498],
      [1.582, -2.07, 1.55, 0.67, 0.266, 7321004],
      [1.64, -2.011, 1.497, 0.564, 0.238, 9752003],
      [1.66, -1.967, 1.443, 0.517, 0.209, 8239281],
      [1.704, -1.804, 1.277, 0.093, 0.085, 8567732],
      [1.705, -1.79, 1.255, 0, 0, 8634808]
    ]);
    windshield(
      s,
      [
        [0.748, 2.13, 0.84, 0.723],
        [0.79, 2.155, 0.837, 0.726],
        [0.903, 2.14, 0.84, 0.732],
        [1.033, 2.1, 0.82, 0.733],
        [1.18, 2.026, 0.741, 0.733],
        [1.31, 1.931, 0.647, 0.733],
        [1.415, 1.832, 0.543, 0.726],
        [1.494, 1.712, 0.438, 0.697],
        [1.568, 1.562, 0.338, 0.61]
      ],
      mint
    );
    windows(s, [-1.647, -1.003, -0.359, 0.285, 0.929], 1.109, 0.609, 0.735);
    s.box(rubber, 2.213, 0.436, 0, 0.019, 0.062, 0.42).box(lamp, 1.813, 1.453, 0, 0.055, 0.082, 0.199).box(4619897, 0, 0.711, 0, 3.673, 0.025, 1.51).box(11066303, 0, 0.738, 0, 3.68, 0.013, 1.511);
    for (const side of [-1, 1]) {
      for (const x of [-1.339, 1.251]) {
        const tire = new Shapes().turn(
          [
            [-0.11, 0, rubber],
            [-0.099, 0.28, rubber],
            [0.037, 0.307, rubber],
            [0.114, 0.292, 1644328],
            [0.132, 0.193, 2498099],
            [0.14, 0.168, 8942732],
            [0.175, 0.126, 13616326],
            [0.178, 0, stone]
          ],
          12
        );
        s.mount(
          new Shapes().relief(0, 0, 0, 0.396, 0.358, 4424315, 14),
          x,
          0.31,
          side * 0.764,
          side < 0 ? Math.PI : 0
        ).mount(tire, x, 0.31, side * 0.72, 0, side * Math.PI / 2);
      }
      s.mount(
        new Shapes().coach(
          [
            [-0.514, 0.459, 0.014, 0.01, coral],
            [-0.414, 0.372, 0.116, 0.063, coral],
            [-0.15, 0.219, 0.192, 0.063, coral],
            [0.262, 0, 0.094, 0.041, coral]
          ],
          8
        ),
        -1.86,
        1.365,
        0.544 * side
      ).oval(gold, 2.059, 0.569, 0.606 * side, 0.162, 0.168, 0.141).oval(lamp, 2.126, 0.58, 0.65 * side, 0.137, 0.119, 0.112).oval(coral, -1.946, 0.527, 0.697 * side, 0.128, 0.117, 0.108);
    }
    return s;
  }
  function pod() {
    const s = new Shapes().coach(
      [
        [-1.84, 0.873, 0.168, 0.204, coral],
        [-1.74, 0.88, 0.524, 0.566, coral],
        [-1.496, 0.88, 0.672, 0.696, coral],
        [-1.442, 0.88, 0.684, 0.705, ivory],
        [-0.277, 0.88, 0.684, 0.713, ivory],
        [0.053, 0.88, 0.629, 0.704, ivory],
        [0.152, 0.688, 0.409, 0.657, ivory],
        [0.313, 0.564, 0.294, 0.684, ivory],
        [0.812, 0.532, 0.277, 0.672, ivory],
        [1.11, 0.537, 0.279, 0.659, ivory],
        [1.429, 0.528, 0.276, 0.534, ivory],
        [1.663, 0.483, 0.211, 0.274, trim],
        [1.813, 0.488, 0.022, 0.026, trim]
      ],
      16,
      0.86
    );
    windshield(
      s,
      [
        [0.741, 1.463, 1.536, 0.615],
        [0.819, 1.452, 1.53, 0.649],
        [0.852, 1.438, 1.513, 0.661],
        [0.904, 1.416, 1.493, 0.663],
        [1.002, 1.337, 1.424, 0.629],
        [1.093, 1.266, 1.346, 0.611],
        [1.22, 1.057, 1.131, 0.533],
        [1.366, 0.862, 0.941, 0.465],
        [1.458, 0.663, 0.739, 0.345],
        [1.514, 0.434, 0.512, 0.226],
        [1.537, 0.162, 0.247, 0.064]
      ],
      ivory,
      true
    );
    s.oval(coral, 1.698, 0.511, 0, 0.199, 0.256, 0.296).oval(trim, 1.878, 0.517, 0, 0.044, 0.149, 0.16).oval(coral, 1.901, 0.517, 0, 0.031, 0.118, 0.129).box(coral, -0.27, 1.572, 0, 0.368, 0.069, 0.362).mount(
      new Shapes().turn(
        [
          [0, 0.14, coral],
          [0.156, 0.126, 16721954],
          [0.207, 0.086, 16744760],
          [0.216, 0, lamp]
        ],
        10
      ),
      -0.27,
      1.597,
      0
    );
    for (const side of [-1, 1]) {
      const z = side * 0.836;
      s.mount(
        new Shapes().coach(
          [
            [-1.702, 0.397, 0.143, 0.125, coral],
            [-1.598, 0.397, 0.245, 0.258, coral],
            [-1.102, 0.397, 0.306, 0.29, coral],
            [-0.244, 0.397, 0.298, 0.288, coral],
            [-0.223, 0.397, 0.302, 0.291, trim],
            [-0.205, 0.397, 0.297, 0.285, ivory],
            [0.997, 0.397, 0.289, 0.272, ivory],
            [1.046, 0.397, 0.292, 0.274, trim],
            [1.094, 0.397, 0.277, 0.273, ivory],
            [1.176, 0.397, 0.238, 0.234, trim],
            [1.205, 0.397, 0.197, 0.201, gold],
            [1.218, 0.397, 0.13, 0.138, lamp],
            [1.243, 0.397, 0.01, 0.01, lamp]
          ],
          12,
          1
        ),
        0,
        0,
        z
      );
      s.box(coral, -0.58, 1.051, 0.691 * side, 0.58, 0.183, 0.038).box(
        coral,
        -0.58,
        1.05,
        0.707 * side,
        0.182,
        0.53,
        0.052,
        0,
        -side * 0.277
      );
    }
    return s;
  }
  function express() {
    const s = new Shapes();
    for (const x of [-3.18, -0.094]) {
      const front = x < -1 ? 1.474 : 1.152;
      const body = new Shapes().coach(
        [
          [-1.495, 0.932, 0.518, 0.504, stone],
          [-1.425, 0.942, 0.642, 0.609, ivory],
          [-1.301, 0.948, 0.685, 0.682, ivory],
          [front - 0.194, 0.948, 0.685, 0.682, ivory],
          [front - 0.038, 0.93, 0.641, 0.639, ivory],
          [front, 0.9, 0.58, 0.581, trim]
        ],
        16,
        0.546
      );
      body.box(gold, -0.1, 0.91, 0, 2.708, 0.739, 1.368).box(ivory, -0.1, 0.455, 0, 2.7, 0.136, 1.325).box(rubber, -0.1, 0.253, 0, 2.81, 0.239, 0.841).box(gold, -0.1, 0.466, 0, 2.772, 0.049, 1.36).box(16773595, -0.1, 1.313, 0, 2.686, 0.023, 1.352);
      windows(body, [-0.956, -0.164, 0.628], 0.964, 0.763, 0.693, true);
      s.mount(body, x, 0, 0);
    }
    s.box(rubber, -1.624, 0.938, 0, 0.379, 1.252, 1.209).mount(
      new Shapes().coach(
        [
          [-0.128, 0, 0.592, 0.617, 3682119],
          [-0.057, 0, 0.636, 0.63, 6574706],
          [0.028, 0, 0.636, 0.63, 4864601],
          [0.141, 0, 0.595, 0.577, 2564663]
        ],
        12,
        0.457
      ),
      -1.64,
      0.946,
      0
    ).shell(
      [
        [0.181, 0.917, 2.445, 0.494, 0.312, stone, 0.944],
        [0.31, 0.894, 2.65, 0.635, 0.362, ivory, 1.388],
        [0.45, 0.871, 2.693, 0.676, 0.365, ivory, 1.443],
        [0.486, 0.866, 2.69, 0.678, 0.365, gold, 1.45],
        [0.56, 0.853, 2.676, 0.688, 0.369, gold, 1.431],
        [0.574, 0.864, 2.65, 0.68, 0.368, ivory, 1.409],
        [0.631, 0.862, 2.608, 0.672, 0.362, ivory, 1.423]
      ],
      6
    );
    windshield(
      s,
      [
        [0.589, 2.635, 1.615, 0.689],
        [0.659, 2.619, 1.606, 0.691],
        [0.774, 2.567, 1.55, 0.68],
        [0.908, 2.483, 1.471, 0.677],
        [1.056, 2.343, 1.331, 0.66],
        [1.208, 2.163, 1.15, 0.634],
        [1.352, 1.956, 0.944, 0.603],
        [1.491, 1.701, 0.689, 0.482],
        [1.557, 1.478, 0.465, 0.356],
        [1.608, 1.218, 0.247, 0.223],
        [1.62, 1.068, 0.196, 0.176]
      ],
      ivory,
      true
    );
    s.oval(ivory, 1.027, 1.548, 0, 0.206, 0.091, 0.3).oval(lamp, 2.657, 0.528, 0, 0.034, 0.043, 0.162, 8);
    for (const sign of [-1, 1]) {
      s.strip(
        [
          [
            [1.006, 0.476, sign * 0.681, gold],
            [1.982, 0.476, sign * 0.614, gold]
          ],
          [
            [1.006, 1.258, sign * 0.68, gold],
            [1.982, 0.51, sign * 0.613, gold]
          ]
        ].map((row) => sign > 0 ? row : row.reverse())
      );
    }
    return new Shapes().mount(s, 0, 1.287, 0);
  }
  function hovercraft() {
    const s = new Shapes().shell([
      [0.024, -1.651, 1.616, 0.912, 0.427, rubber],
      [0.085, -1.767, 1.688, 1.014, 0.521, 2170413],
      [0.229, -1.85, 1.734, 1.117, 0.548, 4143701],
      [0.361, -1.839, 1.729, 1.121, 0.55, 5523810],
      [0.476, -1.778, 1.691, 1.063, 0.538, rubber],
      [0.535, -1.693, 1.62, 0.968, 0.488, 2696760],
      [0.546, -1.673, 1.61, 0.941, 0.475, mint],
      [0.658, -1.665, 1.593, 0.929, 0.466, mint],
      [0.677, -1.632, 1.55, 0.901, 0.447, 10020051],
      [0.68, -1.214, 1.209, 0.06, 0.045, mint]
    ]);
    for (const sign of [-1, 1])
      for (const z of [-0.41, 0, 0.41])
        s.mount(
          new Shapes().strip(
            [
              [0.119, 1.805],
              [0.223, 1.868],
              [0.359, 1.851],
              [0.462, 1.816],
              [0.54, 1.701]
            ].map(([y, x]) => [
              [-x, y, -0.019, 2170159],
              [-x, y, 0.019, 2170159]
            ])
          ),
          0,
          0,
          z,
          sign === 1 ? 0 : Math.PI
        );
    for (let i = -3; i <= 3; i++)
      for (const sign of [-1, 1])
        s.mount(
          new Shapes().strip(
            [
              [0.098, 1.049],
              [0.225, 1.136],
              [0.358, 1.139],
              [0.47, 1.088],
              [0.537, 0.988]
            ].map(([y, z]) => [
              [-0.018, y, z, 1775142],
              [0.018, y, z, 1775142]
            ])
          ),
          i * 0.346,
          0,
          0,
          sign === 1 ? 0 : Math.PI
        );
    const cabin = new Shapes().shell([
      [0.679, -0.575, 1.526, 0.808, 0.333, ivory, 0.551],
      [0.758, -0.547, 1.486, 0.791, 0.303, ivory, 0.54],
      [0.798, -0.53, 1.441, 0.768, 0.271, mint, 0.556],
      [0.839, -0.51, 1.06, 0.75, 0.238, 3561578, 0.216],
      [1.247, -0.412, 0.883, 0.639, 0.173, 2769756, 0.15],
      [1.309, -0.387, 1.094, 0.625, 0.167, mint, 0.375],
      [1.344, -0.392, 1.033, 0.625, 0.156, ivory, 0.236],
      [1.452, -0.352, 0.965, 0.584, 0.131, ivory, 0.215],
      [1.483, -0.296, 0.905, 0.065, 0.052, ivory]
    ]);
    windshield(
      cabin,
      [
        [0.785, 1.493, 0.656, 0.773],
        [0.853, 1.49, 0.665, 0.763],
        [0.914, 1.443, 0.61, 0.729],
        [1.033, 1.357, 0.487, 0.664],
        [1.165, 1.264, 0.451, 0.601],
        [1.249, 1.203, 0.418, 0.585],
        [1.312, 1.151, 0.39, 0.57]
      ],
      mint
    );
    for (const side of [-1, 1]) {
      for (const x of [-0.294, 0.032, 0.367, 0.702])
        cabin.box(mint, x, 1.03, 0.698 * side, 0.064, 0.549, 0.04, -0.09, side * -0.21);
      cabin.box(mint, 1.184, 1.068, 0.526 * side, 0.082, 0.606, 0.066, 0.586, side * -0.197);
    }
    s.mount(cabin, 0, 0, 0, Math.PI).box(ivory, -0.36, 1.496, 0, 0.775, 0.055, 0.683).mount(
      new Shapes().coach(
        [
          [-0.252, 0, 0.063, 0.076, gold],
          [0.252, 0, 0.063, 0.076, gold]
        ],
        8
      ),
      -0.239,
      1.58,
      0,
      Math.PI / 2
    ).box(rubber, 0.133, 1.711, 0.245, 0.043, 0.68, 0.044).box(6705511, 0.133, 1.511, 0.245, 0.115, 0.066, 0.117).box(10784136, 0.129, 1.503, -0.326, 0.147, 0.057, 0.15).box(10784136, -0.641, 1.503, 0.342, 0.147, 0.057, 0.15).oval(lamp, 0.13, 1.598, -0.327, 0.076, 0.091, 0.078, 8).oval(lamp, -0.642, 1.598, 0.342, 0.071, 0.092, 0.076, 8);
    for (const side of [-1, 1]) {
      const fan = new Shapes().turn(
        [
          [-0.155, 0.415, rubber],
          [-0.147, 0.471, gold],
          [0.103, 0.496, gold],
          [0.149, 0.456, 16755802],
          [0.142, 0.397, gold],
          [0.096, 0.386, rubber],
          [-0.158, 0.415, rubber]
        ],
        16
      );
      for (let i = 0; i < 4; i++)
        fan.mount(new Shapes().box(5460068, 0, 0.077, 0, 0.826, 0.023, 0.119, 0.286), 0, 0, 0, i * Math.PI / 4);
      fan.oval(rubber, 0, 0, 0, 0.131, 0.161, 0.132, 9);
      s.mount(fan, 1.119, 1.201, 0.504 * side, 0, 0, 1.498);
    }
    return s;
  }
  function hangar() {
    const s = new Shapes();
    const rows = [
      [-2.31, 1.389, 9931163],
      [-2.29, 1.43, 12036283]
    ];
    for (let i = 0; i < 5; i++) {
      const x = -2.28 + i * 0.451;
      rows.push(
        [x, 1.41, 8878742],
        [x + 0.023, 1.442, 13088463],
        [x + 0.409, 1.442, 11839423],
        [x + 0.442, 1.408, 8680848]
      );
    }
    rows.push(
      [-3e-3, 1.452, 14666187],
      [0.026, 1.416, 12887231],
      [0.027, 1.216, 11703201],
      [0, 1.183, 8344164],
      [-0.119, 1.184, 9790562],
      [-0.147, 1.184, 12486755],
      [-0.186, 1.184, 12026201],
      [-0.217, 1.184, 8871259],
      [-1.468, 1.184, 5455957],
      [-2.31, 1.184, 3616072]
    );
    s.strip(
      rows.map(([x, r, c]) => {
        const row = [[x, 8e-3, -r, c]];
        for (let i = 0; i <= 14; i++) {
          const a = Math.PI * i / 14;
          row.push([x, 1.124 + Math.sin(a) * r * 0.934, -r * Math.cos(a), c]);
        }
        row.push([x, 8e-3, r, c]);
        return row;
      })
    );
    for (const z of [-1, 1]) s.box(16761441, 0.043, 0.484, 1.324 * z, 0.042, 0.398, 0.093);
    return s.mount(outcrop(), -0.835, 0, -1.736, 2.23).box(6508648, -0.94, 0.013, 0, 2.64, 0.02, 2.487).box(5650763, -0.243, 2.204, 0, 0.161, 0.132, 1.079).box(lamp, -0.122, 2.107, 0, 0.099, 0.092, 0.977).box(10390675, -1.643, 0.473, 1.886, 1.43, 0.926, 0.814).box(11969965, -1.646, 0.949, 1.89, 1.481, 0.065, 0.847).box(7890801, -1.44, 0.491, 1.89, 0.065, 0.983, 0.871).box(7890801, -2.206, 0.491, 1.89, 0.065, 0.983, 0.871);
  }
  function shelter(train) {
    const s = new Shapes(), roof = train ? ivory : mint;
    const a = train ? 1.695 : 1.271;
    s.coach(
      [
        [-a, 1.239, 0, 0, roof],
        [-a, 1.252, 0.128, 0.471, roof],
        [-a + 0.041, 1.261, 0.14, 0.49, roof],
        [a - 0.041, 1.261, 0.14, 0.49, roof],
        [a, 1.252, 0.128, 0.471, roof],
        [a, 1.239, 0, 0, roof]
      ],
      16,
      0.568
    ).box(train ? gold : 4689292, 0, 1.239, 0.49, a * 2 - 0.076, 0.064, 0.029).box(15122608, 0, 0.321, 0, 2 * a - 0.388, 0.176, 0.418).box(14526115, 0, 0.46, 0.17, 2 * a - 0.388, 0.21, 0.09).box(14204861, 0, 0.041, 0, 2 * a + 0.467, 0.063, 1.153);
    for (const side of [-1, 1]) s.box(16177085, 0, 0.078, side * 0.469, 2 * a + 0.388, 0.021, 0.148);
    for (let x = -a; x < a; x += 0.48) s.box(11045778, x, 0.074, 0, 0.012, 3e-3, 1.14);
    s.box(train ? gold : 4555900, 0, 1.227, -0.488, a * 2 - 0.069, 0.06, 0.031);
    for (const sign of [-1, 1]) s.box(train ? 16773339 : 10933445, 0, 1.355, 0.433 * sign, a * 2 - 0.092, 0.016, 0.025);
    if (!train)
      for (const x of [-0.511, 0, 0.511]) {
        s.oval(5456983, x, 0.724, 0, 0.172, 0.181, 0.163, 7).oval(4142414, x, 0.474, 0, 0.153, 0.164, 0.133, 7);
      }
    for (const side of [-1, 1]) {
      for (const dz of [-0.269, 0.269]) s.box(rubber, side * (a - 0.207), 0.622, dz, 0.06, 1.211, 0.066);
      s.box(11047844, side * (a - 0.417), 0.146, 0, 0.146, 0.247, 0.339);
    }
    return s;
  }
  function rail() {
    const s = new Shapes().box(5391711, -1.49, 1.242, 0, 8.86, 0.12, 0.632);
    for (const sign of [-1, 1])
      s.box(12822950, -1.49, 1.299, 0.263 * sign, 8.86, 0.247, 0.22).box(
        15458521,
        -1.49,
        1.416,
        0.263 * sign,
        8.86,
        0.035,
        0.168
      );
    for (const u of [-4.37, 1.477])
      s.box(12757426, u, 0.124, 0, 0.851, 0.248, 0.889).box(11573675, u, 0.675, 0, 0.574, 0.866, 0.611).box(8942209, u, 1.126, 0, 0.823, 0.137, 0.874);
    return s;
  }
  function jetty() {
    const s = new Shapes().box(14729659, 0.459, 0.187, -1.927, 2.926, 0.174, 0.876).box(15190716, 0.459, 0.274, -1.927, 2.582, 0.021, 0.623);
    for (const x of [-0.98, 1.887])
      for (const z of [-1.522, -2.326])
        s.mount(
          new Shapes().turn(
            [
              [0, 0.089, 3222857],
              [0.346, 0.085, 6838378],
              [0.35, 0.107, 4275539],
              [0.398, 0.103, stone],
              [0.4, 0, trim]
            ],
            8
          ),
          x,
          0,
          z
        );
    for (let j = 0; j < 7; j++) s.box(10847368, -0.62 + j * 0.366, 0.286, -1.929, 0.015, 3e-3, 0.862);
    return s;
  }
  function waterTile() {
    const size = 96, data = new Uint8Array(size * size * 4);
    const jitter = (i) => 0.417 * Math.sin(i * 93.79);
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const x = i * 7 / size, y = j * 7 / size;
        let first = 10, second = 10;
        for (let u = Math.floor(x) - 1; u <= Math.floor(x) + 1; u++)
          for (let v = Math.floor(y) - 1; v <= Math.floor(y) + 1; v++) {
            const seed = (u + 7) % 7 + 7 * ((v + 7) % 7);
            const d = (u + 0.5 + jitter(seed) - x) ** 2 + (v + 0.5 + jitter(seed + 62) - y) ** 2;
            if (d < first) {
              second = first;
              first = d;
            } else if (d < second) second = d;
          }
        const shine = Math.exp(-25 * (second - first)) * (0.081 + 0.714 * first);
        data.set(
          [9 + shine * 156, 49 + first * 31 + shine * 143, 91 + first * 41 + shine * 123, 255],
          4 * (i + j * size)
        );
      }
    const texture = new DataTexture(data, size, size);
    texture.minFilter = texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }
  function radarBase() {
    return dish().mount(outcrop(), 0.186, 0, 1.856, 0.69).mount(
      new Shapes().turn(
        [
          [-8e-3, 0.528, 8213348],
          [0.32, 0.39, 11499142],
          [0.421, 0, 12025998]
        ],
        7
      ),
      -0.962,
      0,
      1.102
    ).mount(
      new Shapes().turn(
        [
          [-0.01, 0.239, 7424097],
          [0.175, 0.174, 9658741],
          [0.217, 0, 12025998]
        ],
        6
      ),
      1.069,
      0,
      1.82
    );
  }
  var fleet = [
    ["City bus", rocketBus, -0.72],
    ["Rescue ambulance", pod, 0],
    ["Local locomotive and coach", express, 0],
    ["Passenger ferry", hovercraft, 0.2]
  ];
  var Airfield = class {
    cleanup = [];
    restore = [];
    follow = [];
    radar;
    restoreFloor;
    constructor(scene, pools, isLocked) {
      const root = scene.root.parent;
      const rim = verge(scene, pools);
      const { gate, approachAxis: axis } = scene;
      this.follow.push(() => rim.position.set(gate.offsetX, 0, gate.offsetZ));
      const floor = root.getObjectByName("Plaza floor");
      this.restoreFloor = () => {
      };
      if (floor instanceof Mesh && floor.material instanceof MeshBasicNodeMaterial) {
        const surface = floor.material;
        const previous = surface.colorNode;
        const origin = TSL.vec2(gate.offsetX, gate.offsetZ);
        const local = TSL.positionWorld.xz.sub(origin);
        const distance = local.dot(TSL.vec2(axis.x, axis.z));
        const dusk = TSL.mix(TSL.color(16301470), TSL.color(8942767), TSL.smoothstep(-7, 6, distance));
        const edge = local.dot(TSL.vec2(axis.z, -axis.x)).abs().smoothstep(4.6, 9.8);
        const warmth = distance.mul(1.44).sin().mul(0.015);
        surface.colorNode = TSL.mix(dusk, TSL.color(6774421), TSL.smoothstep(1, 42, distance)).mul(
          edge.mul(-0.23).add(1).add(warmth)
        );
        surface.needsUpdate = true;
        this.restoreFloor = () => {
          surface.colorNode = previous;
          surface.needsUpdate = true;
        };
      }
      const masonry = root.getObjectByName("Subway masonry");
      const subway = masonry.parent;
      this.hide(scene, masonry);
      this.attach(stairs().part(scene, true, "stairs"), subway, new Matrix4());
      const footing = radarBase().part(scene, true, "dish");
      this.attach(footing, subway, new Matrix4().makeTranslation(2.243, 0, 0.396));
      this.radar = receiver().part(scene, true, "receiver");
      this.attach(this.radar, footing, new Matrix4().makeRotationY(-1.42));
      pools.add(footing, 0, 0.029, 0, 2.257, 2299182, 0.995, 2.163);
      for (const a of [0, -0.524, -1.57])
        pools.add(footing, 1.085 * Math.sin(a), 0.625, 1.085 * Math.cos(a), 0.668, 16749887, 0.794);
      pools.add(this.radar, 0.653, 3.07, -0.65, 0.647, 16729640, 0.96);
      const lamps = (station, points) => {
        const markers = new Shapes();
        for (const [x, z] of points) {
          markers.mount(
            new Shapes().turn(
              [
                [0, 0.151, rubber],
                [0.054, 0.151, 7754340],
                [0.092, 0.114, glass],
                [0.39, 0.112, 4798277],
                [0.417, 0.129, 16752198],
                [0.479, 0.124, 16772251],
                [0.565, 0.084, 16775891],
                [0.588, 0, 16777198]
              ],
              8
            ),
            x,
            0,
            z
          );
          pools.add(station, x, 0.042, z, 0.97, 16750937, 0.66, 1.01);
          pools.add(station, x, 0.557, z, 0.52, 16746801, 0.62);
        }
        this.attach(markers.part(scene), station, new Matrix4());
      };
      lamps(subway, [
        [-1.312, -1.328],
        [1.39, -1.314],
        [-1.377, 1.287]
      ]);
      for (const [i, [name, build, parked]] of fleet.entries()) {
        const service = root.getObjectByName(name);
        const stop = service.parent;
        const body = build().part(scene, true, ["bus", "pod", "train", "hover"][i]);
        this.hide(
          scene,
          root.getObjectByName(
            ["Bus stop sign and bench", "Ambulance landing", "Local train platform", "Ferry landing"][i]
          )
        );
        if (i === 3)
          for (const side of [-1, 1])
            pools.add(body, side > 0 ? -0.642 : 0.137, 1.612, 0.33 * side, 0.325, 16747044, 0.588);
        for (const x of i === 2 ? [-3.7, -1.47, 0.39, 1.647] : [-1, 1])
          pools.add(body, x, 0.041, 0.124, 2.296, 3547455, i === 2 ? 0.49 : 0.84, i === 2 ? 2.327 : 1.938);
        const pad = new Shapes();
        for (let j = 0; j < 5; j++) {
          if (i === 0) pad.box(14131302, -2.49 + j * 0.967, 0.022, 1.324, 0.52, 0.016, 0.153);
          if (i === 1) pad.box(14131302, 2.324, 0.022, -1.66 + j * 0.81, 0.094, 0.012, 0.469);
        }
        if (i === 0 || i === 1) this.attach(pad.part(scene, false), stop, new Matrix4());
        if (i === 0 || i === 1)
          for (const side of [-1, 1])
            pools.add(body, i === 0 ? 2.23 : 1.29, i === 0 ? 0.606 : 0.412, side * (i === 0 ? 0.66 : 0.839), 0.604);
        if (i === 1) pools.add(body, -0.27, 1.866, 0, 0.568, 16728869, 0.76);
        if (i === 3) {
          const lagoon = stop.getObjectByName("Ferry canal");
          if (lagoon instanceof Mesh && lagoon.material instanceof MeshBasicNodeMaterial) {
            const old = lagoon.scale.clone(), material = lagoon.material;
            const previous = material.colorNode, x = lagoon.position.x, texture = waterTile();
            lagoon.scale.z = 2.513;
            lagoon.position.x -= 0.928;
            const uv = TSL.positionLocal.xz.mul(TSL.vec2(0.36, 0.896));
            const t = TSL.time.mul(0.046);
            const swell = uv.y.mul(12).add(t.mul(9)).sin().mul(0.021);
            material.colorNode = TSL.texture(texture, uv.add(TSL.vec2(swell, t)).fract()).rgb;
            material.needsUpdate = true;
            this.cleanup.push(() => {
              lagoon.scale.copy(old);
              lagoon.position.x = x;
              material.colorNode = previous;
              material.needsUpdate = true;
              texture.dispose();
            });
          }
          lamps(stop, [
            [-0.752, -1.947],
            [1.637, -1.947]
          ]);
          this.attach(jetty().part(scene, true, "jetty"), stop, new Matrix4());
        }
        if (i === 2)
          lamps(stop, [
            [0.143, 2.278],
            [-3.86, 2.278]
          ]);
        for (const child of service.children) {
          if (!child.visible || !("paint" in child || child.children.length)) continue;
          this.hide(scene, child);
        }
        const wide = new Matrix4().makeScale(1, 1, 1.17);
        const dock = new Matrix4().makeTranslation(parked, 0, 0);
        body.matrixAutoUpdate = false;
        this.follow.push(() => {
          const locked = isLocked(i + 1);
          body.visible = locked || service.visible;
          if (!body.visible) return;
          const parent = locked ? stop : service;
          parent.updateWorldMatrix(true, false);
          body.matrix.copy(parent.matrixWorld);
          if (locked) body.matrix.multiply(dock);
          if (i === 3) body.matrix.multiply(wide);
          body.matrixWorldNeedsUpdate = true;
          body.paint.color.setHex(locked ? 15919345 : 16777215);
        });
        if (i === 0 || i === 2) {
          const train = i === 2;
          const x = train ? -1.856 : -0.809, z = train ? 2.203 : 2.506;
          const bench = shelter(train).part(scene, true, train ? "platform" : "shelter");
          if (!train)
            lamps(stop, [
              [x + 1.568, z],
              [x - 1.571, z]
            ]);
          pools.add(bench, 0, 0.102, 0, 2.624, 3285046, 0.68, 0.91);
          this.attach(bench, stop, new Matrix4().makeTranslation(x, 0, z));
          if (train) {
            this.attach(rail().part(scene, true, "rail"), stop, new Matrix4());
            for (const x2 of [-4.37, 1.477]) pools.add(stop, x2, 0.029, 0, 1.237, 2430774, 0.92, 1.1);
            pools.add(body, 2.693, 1.816, 0, 0.42, 16750633, 0.72);
          }
        }
        if (i === 1) {
          lamps(stop, [
            [-0.601, 1.554],
            [-0.601, -1.554]
          ]);
          const arch = hangar().part(scene, true, "hangar");
          pools.add(arch, 0.079, 1.949, 0, 1.031, 16751671, 0.52);
          for (const side of [-1, 1]) pools.add(arch, 0.104, 0.453, side * 1.324, 0.567, 16747322, 0.7);
          pools.add(arch, -1.275, 0.041, 0, 3.45, 2299954, 0.96, 2.823);
          this.attach(arch, stop, new Matrix4().makeTranslation(-0.659, 0.017, 0));
        }
      }
    }
    hide(scene, part) {
      scene.replaceSolids?.(part);
      if (part.visible) {
        this.restore.push(part);
        part.visible = false;
      }
    }
    attach(part, parent, offset) {
      part.matrixAutoUpdate = false;
      this.follow.push(() => {
        parent.updateWorldMatrix(true, false);
        part.matrix.multiplyMatrices(parent.matrixWorld, offset);
        part.matrixWorldNeedsUpdate = true;
      });
    }
    update(age) {
      for (const pose of this.follow) pose();
      this.radar.matrix.multiply(this.turn.makeRotationY(0.145 * Math.sin(age * 0.82)));
    }
    turn = new Matrix4();
    dispose() {
      this.restoreFloor();
      for (const reset of this.cleanup) reset();
      for (const part of this.restore) part.visible = true;
    }
  };

  // src/lte/eventClass/alien-pickup/flight.ts
  var passSeconds = 3.6;
  var approachSeconds = 0.8;
  var liftSeconds = 1.42;
  var departureSeconds = 0.94;
  var beamRadius = 1.14;
  function flightOffset(s) {
    if (s.lock > 0) return Math.min(0, (passSeconds - s.lock) / approachSeconds - 1);
    return 1 - s.depart / departureSeconds;
  }

  // src/lte/eventClass/alien-pickup/PassengerDisplay.ts
  var digits = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
  var segments = [
    [0, 5, 6, 2],
    [3, 2.5, 2, 5],
    [3, -2.5, 2, 5],
    [0, -5, 6, 2],
    [-3, -2.5, 2, 5],
    [-3, 2.5, 2, 5],
    [0, 0, 6, 2]
  ];
  var PassengerDisplay = class {
    constructor(scene) {
      this.scene = scene;
      this.plate = new Shapes().box(3156037, 0, 0, 0, 44, 20, 1).oval(15986687, -13, 3, 1, 3.1, 3.1, 1).oval(15986687, -13, -3, 1, 4.4, 2.8, 1).part(scene, false);
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", this.positions);
      const indices = [], normals = [];
      for (let i = 0; i < this.positions.count; i += 4) {
        indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
        for (let j = 0; j < 4; j++) normals.push(0, 0, 1);
      }
      geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
      geometry.setIndex(indices);
      const paint = scene.paint(0.82);
      paint.color.setHex(14221170);
      this.lights = scene.clay(geometry, paint);
      this.plate.add(this.lights);
    }
    scene;
    plate;
    lights;
    positions = new Float32BufferAttribute(new Float32Array(10 * 7 * 4 * 3), 3);
    last = 0;
    pulse = 0;
    update(ship, count, time) {
      const { plate, scene } = this;
      plate.visible = ship.visible && count > 0;
      if (!plate.visible) {
        this.last = 0;
        return;
      }
      if (count !== this.last) {
        this.last = count;
        this.pulse = time;
        const text = String(count);
        const width = Math.min(10, 26 / text.length);
        let cursor = 0;
        for (let i = 0; i < text.length; i++) {
          const mask = digits[Number(text[i])];
          for (let j = 0; j < 7; j++) {
            if (!(mask & 1 << j)) continue;
            const [x, y, w, h] = segments[j];
            const cx = 6 + (i - (text.length - 1) / 2 + x / 10) * width;
            const half = w * width / 20;
            this.positions.setXYZ(cursor++, cx - half, y - h / 2, 1);
            this.positions.setXYZ(cursor++, cx + half, y - h / 2, 1);
            this.positions.setXYZ(cursor++, cx + half, y + h / 2, 1);
            this.positions.setXYZ(cursor++, cx - half, y + h / 2, 1);
          }
        }
        this.positions.array.fill(0, cursor * 3);
        this.lights.needsUpdate = true;
      }
      const pixel = 2 / (390 * scene.camera.projectionMatrix.elements[0]);
      plate.quaternion.copy(scene.camera.quaternion);
      plate.position.copy(ship.position);
      plate.translateY(2.28 + pixel * 6);
      plate.translateZ(1.2);
      plate.scale.setScalar(pixel * (1 + 0.18 * Math.max(0, 1 - (time - this.pulse) / 0.28)));
    }
  };

  // src/lte/eventClass/alien-pickup/TractorBeam.ts
  function tractorBeam() {
    const positions = [], colors = [], indices = [];
    const rings = [
      // radius, height, opacity
      [0, 0, 0.91],
      [0.7, 0, 0.76],
      [0.97, 0, 0.54],
      [1.07, 0, 0.16],
      [1.5, 0, 0],
      [1, 0, 0.21],
      [0.82, 0.25, 0.29],
      [0.42, 0.92, 0.67],
      [0.41, 1, 0.92]
    ];
    const sides = 22;
    for (const [j, [r, h, alpha]] of rings.entries()) {
      for (let i = 0; i < sides; i++) {
        const a = 2 * Math.PI * i / sides;
        positions.push(Math.sin(a) * r, h, Math.cos(a) * r);
        colors.push(0.61 + h * 0.32, 1, 0.055 + h * 0.29, alpha);
        if (!j || j === 5) continue;
        const k = (j - 1) * sides + i, next = (j - 1) * sides + (i + 1) % sides;
        indices.push(k, next, k + sides, next, next + sides, k + sides);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Float32BufferAttribute(colors, 4));
    geometry.setIndex(indices);
    return geometry;
  }
  function pulseRing() {
    const p = [], c = [], indices = [];
    for (let i = 0; i < 32; i++) {
      const a = i * Math.PI / 16;
      for (const [r, alpha] of [
        [0.86, 0],
        [0.973, 0.66],
        [1, 0.98],
        [1.1, 0]
      ]) {
        p.push(Math.sin(a) * r, 0, Math.cos(a) * r);
        c.push(0.86, 1, 0.37, alpha);
      }
      for (let j = 0; j < 3; j++) {
        const k = 4 * i + j, l = (k + 4) % 128;
        indices.push(k, l, k + 1, l, l + 1, k + 1);
      }
    }
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(p, 3));
    g.setAttribute("color", new Float32BufferAttribute(c, 4));
    g.setIndex(indices);
    return g;
  }

  // src/lte/eventClass/alien-pickup/Saucer.ts
  var ink = 3617607;
  var green = 13303605;
  var clamp = (x) => Math.min(1, Math.max(0, x));
  var ease = (t) => clamp(t) ** 2 * (3 - 2 * clamp(t));
  function spacecraft() {
    const s = new Shapes().turn(
      [
        [-0.355, 0, 16449454],
        [-0.355, 0.57, 16187285],
        [-0.34, 0.65, 12386062],
        [-0.31, 0.68, 7639076],
        [-0.305, 0.71, 12834926],
        [-0.255, 1.19, 12823756],
        [-0.16, 1.71, 11967915],
        [-0.1, 1.87, 12161977],
        [0, 1.96, 14925815],
        [0.095, 1.975, 15980287],
        [0.18, 1.95, 13348863],
        [0.27, 1.84, 11967219],
        [0.34, 1.65, 9731019],
        [0.39, 1.31, 8678075],
        [0.4, 1.02, 5851276],
        [0.47, 0.98, 13812991],
        [0.49, 0.93, 11966463],
        [0.47, 0.88, 3549284],
        [0.43, 0, 2366279]
      ],
      44
    );
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      s.mount(
        new Shapes().turn(
          [
            [-0.084, 0, 15531898],
            [-0.08, 0.255, green],
            [-0.064, 0.32, 12254992],
            [-0.041, 0.346, 8956962],
            [0.025, 0.36, 11918918]
          ],
          18
        ),
        1.27 * Math.sin(a),
        -0.245,
        1.27 * Math.cos(a),
        a,
        -0.14
      );
    }
    s.oval(8435507, 0, 0.73, 0, 0.257, 0.31, 0.23).oval(10021438, 0, 1.147, 0, 0.411, 0.403, 0.386, 24);
    for (const side of [-1, 1]) {
      s.mount(
        new Shapes().oval(1643565, 0, 0, 0, 0.115, 0.158, 0.066, 16).oval(16777215, -0.023, 0.044, 0.061, 0.028, 0.034, 0.012, 8),
        side * 0.174,
        1.109,
        0.332,
        side * 0.43,
        0,
        side * -0.32
      ).oval(9623355, 0.318 * side, 0.78, 0.438, 0.093, 0.114, 0.096);
    }
    return s.oval(ink, 0, 0.964, 0.36, 0.037, 0.043, 0.019, 8);
  }
  function canopy() {
    const g = new SphereGeometry(1.015, 28, 9, 0, 2 * Math.PI, 0, Math.PI / 2);
    g.scale(1, 1.33, 1).translate(0, 0.431, 0);
    const n = g.getAttribute("normal"), rgba = [];
    for (let i = 0; i < n.count; i++) {
      const x = n.getX(i), y = n.getY(i), z = n.getZ(i);
      const rim = (1 - Math.abs(z * 0.94 - y * 0.28 + x * 0.18)) ** 3;
      const spec = Math.exp(-((x + 0.61) ** 2 * 45 + (y - 0.53) ** 2 * 110)) + Math.exp(-((x - 0.791) ** 2 * 140 + (y - 0.48) ** 2 * 74));
      rgba.push(
        0.09 + rim * 0.73 + spec,
        0.09 + rim * 0.78 + spec,
        0.41 + rim + spec,
        Math.min(1, 0.068 + rim * 0.71 + spec)
      );
    }
    g.setAttribute("color", new Float32BufferAttribute(rgba, 4));
    return g;
  }
  function decoy() {
    const white = 16775921;
    const s = new Shapes().oval(white, 0, 0, 0, 0.84, 0.6, 0.62, 20).oval(ink, 0.24, 0.31, 0.08, 0.42, 0.33, 0.57).oval(ink, -0.57, -0.03, 0, 0.32, 0.46, 0.49).oval(white, -0.65, 0.14, 0.39, 0.56, 0.52, 0.5, 18).oval(16749481, -0.72, -0.03, 0.79, 0.51, 0.29, 0.27, 16);
    for (const side of [-1, 1]) {
      s.oval(ink, -0.66 + side * 0.5, 0.45, 0.38, 0.23, 0.12, 0.14).oval(16621228, -0.66 + side * 0.54, 0.456, 0.471, 0.147, 0.067, 0.063).oval(16763765, -0.66 + side * 0.29, 0.61, 0.37, 0.09, 0.17, 0.09).oval(ink, -0.69 + side * 0.225, 0.28, 0.812, 0.068, 0.084, 0.065).oval(16710650, -0.71 + side * 0.225, 0.313, 0.864, 0.017, 0.02, 0.016).oval(10307934, -0.72 + side * 0.18, -0.01, 1.04, 0.061, 0.074, 0.032);
      for (const x of [-0.42, 0.44])
        s.oval(white, x, -0.47, side * 0.29, 0.15, 0.28, 0.15).oval(ink, x, -0.69, side * 0.29, 0.155, 0.128, 0.155);
    }
    return s;
  }
  function rider(scene) {
    const root = new Group();
    scene.root.add(root);
    root.add(
      new Shapes().oval(ink, 0, 0.21, 0, 0.188, 0.188, 0.188).oval(ink, 0, -0.04, 0, 0.12, 0.167, 0.089, 8).part(scene)
    );
    const limbs = [-1, 1].map((side) => {
      const arm = new Shapes().oval(ink, 0.109 * side, 0, 0, 0.135, 0.047, 0.049, 8).part(scene);
      const leg = new Shapes().oval(ink, 0, -0.091, 0, 0.054, 0.122, 0.057, 8).part(scene);
      arm.position.set(0.089 * side, 0.01, 0);
      leg.position.set(0.06 * side, -0.147, 0);
      root.add(arm, leg);
      return { side, arm, leg };
    });
    return {
      root,
      pose(t) {
        root.rotation.set(0.45 * Math.cos(t * 7), t * 3, 0.9 * Math.sin(t * 4));
        for (const { side, arm, leg } of limbs) {
          arm.rotation.z = side * 0.55 + 0.9 * Math.sin(t * 14);
          leg.rotation.x = side * 0.88 * Math.cos(t * 12);
        }
      }
    };
  }
  var Saucer = class {
    constructor(scene, pools) {
      this.scene = scene;
      this.display = new PassengerDisplay(scene);
      this.ship = spacecraft().part(scene, true, "saucer");
      this.ship.name = "Pickup saucer";
      this.beam.name = "Tractor beam";
      this.ring.name = "Pickup warning";
      this.cone = pools.layer(this.beam, tractorBeam());
      this.pulse = pools.layer(this.ring, pulseRing());
      pools.layer(this.ship, canopy());
      this.dust = Array.from(
        { length: 32 },
        (_, i) => pools.add(this.beam, 0, 0, 0, 0.08, i % 3 === 0 ? 16777201 : 15007556, 0.92)
      );
      for (const x of [-1, 1]) pools.add(this.ship, x * 0.75, 0.978, 0.51, 0.24, 14671871, 0.46);
      this.ship.scale.setScalar(1.17);
      pools.add(this.ship, 0, -0.42, 0.23, 1.12, 14155559, 0.57);
      this.runningLights = Array.from({ length: 6 }, (_, i) => {
        const a = i * Math.PI / 3;
        return pools.add(this.ship, 1.28 * Math.sin(a), -0.36, 1.28 * Math.cos(a), 0.69, 12451609, 0.66);
      });
      this.cow = decoy().part(scene, true, "decoy");
      scene.root.add(this.beam, this.ring);
      this.beam.matrixAutoUpdate = false;
      this.riders = Array.from({ length: 3 }, () => rider(scene));
    }
    scene;
    display;
    ship;
    cow;
    beam = new Group();
    ring = new Group();
    pulse;
    cone;
    dust;
    riders;
    runningLights;
    hit(raycaster) {
      return this.ship.visible && raycaster.ray.distanceSqToPoint(this.ship.position) < 2.32 ** 2;
    }
    pose(s) {
      const { ship, cow, beam } = this;
      const { x, z, time, protectedLeft, escape } = s;
      const leaving = protectedLeft > 0;
      const locked = s.lock > 0;
      const age = passSeconds - s.lock;
      ship.visible = leaving ? escape < 3.93 : locked || s.depart > 0;
      cow.visible = leaving && escape < 3.93;
      beam.visible = leaving ? escape < 2.6 : locked && age >= approachSeconds;
      this.ring.visible = leaving ? beam.visible : locked;
      for (const r of this.riders) r.root.visible = false;
      this.display.update(ship, leaving ? s.rescued - s.returned : s.captured, time);
      if (!ship.visible) return;
      const offset = leaving ? s.recall * (1 - clamp(escape / 0.7)) + clamp((escape - 2.56) / 1.37) : flightOffset(s);
      const flight = offset * offset;
      const right = this.scene.camera.matrixWorld.elements;
      const sweep = Math.sign(offset) * flight * (14 + 1 / this.scene.camera.projectionMatrix.elements[0]);
      const height = 4.26 + 0.14 * Math.sin(time * 2.5);
      const wobble = leaving ? ease((escape - 0.92) / 0.24) * Math.sin(escape * 17) : 0;
      const { gate, approachAxis: axis } = this.scene;
      const side = (x - gate.offsetX) * axis.z - (z - gate.offsetZ) * axis.x;
      const dx = 2.69 - 0.48 * side, dz = -1.11;
      ship.position.set(x + dx + sweep * right[0], height + flight * 4.8, z + dz + sweep * right[2]);
      ship.quaternion.copy(this.scene.camera.quaternion);
      ship.rotateZ(-0.19 + 0.51 * offset + 0.068 * Math.sin(time * 2.4) + wobble * 0.36);
      ship.rotateX(-0.29 + 0.053 * Math.sin(time * 2));
      ship.rotateY(-0.26 + 0.22 * Math.sin(time * 1.6));
      for (let i = 0; i < this.runningLights.length; i++) {
        const lit = (0.5 + 0.5 * Math.cos(time * 10 - i * Math.PI / 3)) ** 3;
        this.runningLights[i].width = 0.46 + lit * 0.65;
      }
      const reverse = leaving && escape >= 1.02;
      const power = leaving ? (1 - ease((escape - 2.34) / 0.26)) * (1 - flight) : ease((age - approachSeconds) / 0.12) * ease(s.lock / 0.2);
      const radius = beamRadius * power;
      beam.matrix.set(radius, dx, 0, x, 0, height - 0.25, 0, 0.028, 0, dz, radius, z, 0, 0, 0, 1);
      beam.matrixWorldNeedsUpdate = true;
      this.cone.tint.setHex(reverse ? 5897471 : 16777215);
      this.cone.opacity = power * 0.965;
      this.ring.position.set(x, 0.05, z);
      if (locked && age < approachSeconds) {
        const aim = ease(age / approachSeconds);
        const size = beamRadius * (1.6 - 0.6 * aim);
        this.ring.scale.set(size, 1, size);
        this.pulse.tint.setHex(16763257);
        this.pulse.opacity = ease(age / 0.13);
        return;
      }
      if (!leaving && !beam.visible) return;
      const cycle = (reverse ? escape - 1.02 : leaving ? escape : age - approachSeconds) * 1.91 % 1;
      const pulseRadius = radius * (reverse ? 0.42 + cycle * 1.39 : 1.32 - 0.92 * cycle);
      this.ring.scale.set(pulseRadius, 1, pulseRadius);
      this.pulse.tint.copy(this.cone.tint);
      this.pulse.opacity = power * Math.sin(cycle * Math.PI) * 0.87;
      for (let i = 0; i < this.dust.length; i++) {
        const speck = this.dust[i];
        const age2 = (i * 0.618 + time * (0.31 + i % 5 * 0.049)) % 1;
        const u = reverse ? 1 - age2 : age2;
        const a = i * 2.4 + time * (i % 2 ? 1.4 : -1.03), r = (0.31 + i % 7 * 0.119) * (1 - u * 0.74);
        speck.center.set(r * Math.cos(a), u * 0.97, r * Math.sin(a));
        speck.width = power * (i % 4 === 0 ? 0.205 : 0.123) * Math.sin(age2 * Math.PI);
      }
      if (leaving) {
        const lift = ease((escape - 0.18) / 0.91);
        cow.scale.setScalar(1.34 * ease(escape / 0.41) * (1 + 0.11 * Math.sin(escape * 15)));
        cow.position.set(x + dx, height, z + dz);
        if (escape > 2.56) cow.position.copy(ship.position);
        cow.position.y -= height - 0.68 - lift * (height - 1.35);
        cow.position.x -= (dx - 0.47) * (1 - lift) + 0.48 * lift;
        cow.position.z -= dz * (1 - lift) - 1.03 * lift;
        cow.quaternion.copy(this.scene.camera.quaternion);
        cow.rotateZ(-0.1 + 2.27 * lift + wobble * 0.23);
        cow.rotateY(-0.45);
        cow.rotateX(0.23);
      }
      for (let i = 0; i < 3; i++) {
        const r = this.riders[i];
        const t = s.time - s["pickup" + i];
        if (leaving) {
          const wave = Math.min(4, Math.max(0, Math.floor((escape - 0.93 - i * 0.13) / 0.74)));
          const fall = (escape - 0.93 - i * 0.13) / 0.74 - wave;
          if (wave * 3 + i >= s.rescued || fall < 0 || fall >= 1 || escape > 2.46) continue;
          r.root.position.set(
            x + (dx + 1.08) * (1 - fall) + (i - 1) * 0.68 * fall,
            height - 0.44 - (height - 0.79) * fall * fall,
            z + dz * (1 - fall) + 0.52 * fall
          );
          r.root.scale.setScalar(ease(fall * 4));
          r.pose(fall + i);
        } else {
          if (t < 0 || t >= liftSeconds) continue;
          const u = t / liftSeconds, a = 6 * u + i * 2.09;
          r.root.position.set(
            x + dx * u + Math.sin(a) * 0.52 * (1 - u),
            0.34 + u * (height - 0.62),
            z + dz * u + Math.cos(a) * 0.52 * (1 - u)
          );
          r.root.scale.setScalar(1.28 * (1 - ease((u - 0.74) / 0.26)));
          r.pose(t + i);
        }
        r.root.visible = true;
      }
    }
  };

  // src/lte/eventClass/alien-pickup/index.ts
  var sounds = {
    lock: [
      { waveform: "sine", fromHz: 360, toHz: 590, decayMs: 180, gain: 0.045, delayMs: 0 },
      { waveform: "sine", fromHz: 490, toHz: 820, decayMs: 220, gain: 0.037, delayMs: 145 }
    ],
    lift: [{ waveform: "triangle", fromHz: 215, toHz: 1240, attackMs: 70, decayMs: 520, gain: 0.033, delayMs: 0 }],
    decoy: [
      { waveform: "sine", fromHz: 135, toHz: 580, decayMs: 510, gain: 0.031, delayMs: 0 },
      { waveform: "triangle", fromHz: 360, toHz: 87, decayMs: 360, gain: 0.022, delayMs: 920 },
      { waveform: "sine", fromHz: 95, toHz: 164, decayMs: 500, gain: 0.036, delayMs: 1050 },
      { waveform: "sine", fromHz: 164, toHz: 72, decayMs: 450, gain: 0.036, delayMs: 1410 },
      { waveform: "triangle", fromHz: 172, toHz: 1170, attackMs: 90, decayMs: 820, gain: 0.021, delayMs: 1980 }
    ]
  };
  var passengersPerPickup = 8;
  var holds = ["hold0", "hold1", "hold2", "hold3", "hold4"];
  var rescueLine = "Free {count} passengers. Safe for 5 min.";
  function createEncounter(ctx, hitTest) {
    const { gameplay, scene, audio } = ctx;
    const { state: s } = gameplay;
    const { gate, approachAxis: axis } = scene;
    const target = { x: 0, z: 0 };
    let scanIn = 0;
    function offer() {
      gameplay.offer({
        title: "Launch the decoy",
        description: rescueLine,
        count: {
          singular: "Free {count} passenger. Safe for 5 min.",
          other: rescueLine,
          value: () => s.captured,
          color: 6373051,
          bold: true
        },
        videoDismissed: "Finish the video to launch the decoy.",
        instance: s.round,
        useActionArt: true,
        icon: [],
        hitTest
      });
    }
    function runway() {
      const depth = gate.radius + 7;
      target.x = gate.offsetX + axis.x * depth;
      target.z = gate.offsetZ + axis.z * depth;
    }
    function findTarget() {
      if (!gameplay.targetWalker(target, true)) return false;
      return (target.x - gate.offsetX) * axis.x + (target.z - gate.offsetZ) * axis.z >= gate.radius + 0.45;
    }
    function resume() {
      if (!s.round) {
        Object.assign(s, {
          round: 1,
          time: 0,
          lock: 0,
          depart: 0,
          recall: 0,
          wait: 6,
          protectedLeft: 0,
          escape: 0,
          arrivals: 0,
          quota: 0,
          captured: 0,
          rescued: 0,
          returned: 0,
          pickup0: -10,
          pickup1: -10,
          pickup2: -10
        });
        runway();
        s.x = target.x;
        s.z = target.z;
      }
      gameplay.passengers.onArrival(() => {
        if (!s.protectedLeft && ++s.arrivals === passengersPerPickup) {
          s.arrivals = 0;
          s.quota++;
        }
        return null;
      });
      if (!s.protectedLeft && s.captured) offer();
    }
    function rescue() {
      s.recall = flightOffset(s);
      if (s.recall === 1) {
        runway();
        s.x = target.x;
        s.z = target.z;
      }
      s.depart = 0;
      s.protectedLeft = 300;
      s.escape = 0;
      s.rescued = s.captured;
      s.returned = s.captured = s.lock = s.quota = s.arrivals = 0;
      gameplay.offer();
      audio.play(sounds.decoy);
    }
    function release() {
      if (s.returned >= s.rescued || s.escape < 1.67) return;
      const waves = Math.min(7, 1 + Math.floor((s.escape - 1.67) / 0.13));
      let due = Math.min(96, Math.ceil(s.rescued * waves / 7) - s.returned);
      if (due <= 0) return;
      for (let slot = 0; slot < holds.length && due > 0; slot++) {
        const key = holds[slot];
        if (!s[key]) continue;
        const count = Math.min(s[key], due);
        const fare = ctx.read.stations[slot].ringsPerWalker;
        const unit = fare.compareToNumber(1) < 0 ? "1" : fare.toIntegerString();
        const spread = (s.returned % 3 - 1) * 0.68;
        const sent = gameplay.spawnWalkers(
          slot,
          count,
          unit,
          s.x + axis.z * spread + axis.x * 0.55,
          s.z - axis.x * spread + axis.z * 0.55
        );
        s[key] -= sent;
        s.returned += sent;
        due -= sent;
        if (sent < count) break;
      }
    }
    function waitForPass(dt) {
      s.depart = Math.max(0, s.depart - dt);
      s.wait = Math.max(0, s.wait - dt);
      if (s.wait || !s.quota || gameplay.passengers.available <= 2) return;
      scanIn -= dt;
      if (scanIn > 0) return;
      scanIn = 0.12;
      runway();
      if (!findTarget()) return;
      s.x = target.x;
      s.z = target.z;
      s.lock = passSeconds;
      s.next = approachSeconds + 0.12;
      s.attempt = 0;
      s.lastLift = -10;
      audio.play(sounds.lock);
    }
    function track(dt) {
      scanIn -= dt;
      if (scanIn <= 0) {
        scanIn = 0.1;
        target.x = s.x;
        target.z = s.z;
        if (!findTarget()) {
          target.x = s.x;
          target.z = s.z;
        }
      }
      const dx = target.x - s.x, dz = target.z - s.z;
      const step = Math.min(1, 7.6 * dt / Math.max(1e-3, Math.hypot(dx, dz)));
      s.x += dx * step;
      s.z += dz * step;
    }
    const before = new Array(holds.length);
    function abduct(dt) {
      s.lock = Math.max(0, s.lock - dt);
      if (s.lock > passSeconds - approachSeconds) track(dt);
      if (s.attempt < 3) s.next -= dt;
      if (s.attempt < 3 && s.next <= 0) {
        const i = s.attempt++;
        s.next += 0.54;
        const limit = Math.min(Math.ceil(s.quota / (3 - i)), gameplay.passengers.available - 2);
        if (limit > 0) {
          const stations = ctx.read.stations;
          for (let j = 0; j < holds.length; j++) before[j] = stations[j].unpaidWalkers;
          const hits = gameplay.hitWalkers(s.x, s.z, s.x, s.z, beamRadius, limit);
          if (hits) {
            const after = ctx.read.stations;
            for (let j = 0; j < holds.length; j++) {
              const key = holds[j];
              s[key] = (s[key] ?? 0) + before[j] - after[j].unpaidWalkers;
            }
            s["pickup" + i] = s.lastLift = s.time;
            s.quota -= hits;
            s.captured += hits;
            if (s.captured === hits) offer();
            audio.play(sounds.lift);
          }
        }
      }
      const done = !s.quota || s.attempt === 3 || gameplay.passengers.available <= 2;
      if (!s.lock || done && s.lock <= passSeconds - approachSeconds && s.time - s.lastLift >= liftSeconds) {
        s.wait = 4 + s.lock;
        s.depart = departureSeconds;
        s.lock = s.quota = 0;
      }
    }
    return {
      resume,
      update(seconds) {
        if (!s.protectedLeft && gameplay.takeAction()) rescue();
        while (seconds > 0) {
          if (s.protectedLeft > 0) {
            const dt = Math.min(seconds, s.protectedLeft);
            s.escape += dt;
            s.time += dt;
            seconds -= dt;
            s.protectedLeft -= dt;
            release();
            if (!s.protectedLeft && s.returned < s.rescued) {
              s.protectedLeft = 0.1;
              break;
            }
            if (!s.protectedLeft) {
              s.round++;
              s.time = 0;
              s.pickup0 = s.pickup1 = s.pickup2 = -10;
              s.wait = 6;
              runway();
              s.x = target.x;
              s.z = target.z;
            }
          } else {
            const dt = Math.min(0.1, seconds);
            s.time += dt;
            if (s.lock > 0) abduct(dt);
            else waitForPass(dt);
            seconds -= dt;
          }
        }
      }
    };
  }
  function createEvent(ctx) {
    const pools = new LightPools(ctx.scene);
    const { saucer, airfield } = ctx.scene.buildParts(() => ({
      saucer: new Saucer(ctx.scene, pools),
      airfield: new Airfield(ctx.scene, pools, (slot) => ctx.read.stations[slot].state === "locked")
    }));
    pools.build();
    const encounter = createEncounter(ctx, (ray) => saucer.hit(ray));
    function draw() {
      const { state } = ctx.gameplay;
      airfield.update(state.time);
      saucer.pose(state);
      pools.update();
    }
    function start() {
      encounter.resume();
      draw();
    }
    return {
      audioPreviews: sounds,
      onStart: start,
      onResume: start,
      update(dt) {
        encounter.update(dt);
        draw();
      },
      onEnd() {
        ctx.gameplay.passengers.onArrival(null);
        ctx.gameplay.offer();
      },
      dispose() {
        ctx.gameplay.passengers.onArrival(null);
        airfield.dispose();
      }
    };
  }
  return __toCommonJS(index_exports);
})();

return behavior;
}
export function bind(host) { return packageExports(host).createEvent; }