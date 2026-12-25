import { Mesh, MeshGeometry, Shader, UniformGroup } from 'pixi.js';

type RingKind = 'dial' | 'dashes' | 'meter' | 'handle' | 'progress';
const kinds = { dial: 0, dashes: 1, meter: 2, handle: 3, progress: 4 };
const segments = 160;
const directions = new Float32Array((segments + 1) * 2);
for (let i = 0; i <= segments; i++) {
  directions[i * 2] = Math.cos(i * 2 * Math.PI / segments);
  directions[i * 2 + 1] = Math.sin(i * 2 * Math.PI / segments);
}

const vertex = `#version 300 es
in vec2 aPosition;
uniform mat3 uProjectionMatrix, uWorldTransformMatrix, uTransformMatrix;
uniform vec4 uColor, uWorldColorAlpha;
uniform float uScale;
out vec2 vPoint;
out float vOpacity;
void main() {
  vPoint = aPosition * uScale;
  vOpacity = uColor.a * uWorldColorAlpha.a;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.)).xy, 0., 1.);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 vPoint;
in float vOpacity;
uniform vec2 uRadii;
uniform float uKind, uStroke, uPhase, uFill, uDashScale, uScale;
out vec4 finalColor;
const float TAU = 6.28318530718;
float cover(float distanceToEdge) {
  float pixel = max(.001, length(vec2(dFdx(distanceToEdge), dFdy(distanceToEdge))));
  return clamp(.5 - distanceToEdge / pixel, 0., 1.);
}
float tangentSpeed(float angle) {
  return length(uRadii * vec2(-sin(angle), cos(angle)));
}
void main() {
  vec2 q = vPoint / uRadii;
  float r = max(length(q), .00001);
  vec2 unit = q / r;
  // Convert the implicit ellipse distance into CSS pixels along its screen normal.
  float offset = (r - 1.) / max(.000001, length(unit / uRadii));
  float angle = atan(q.y, q.x);
  float edge = abs(offset) - uStroke * .5;
  vec3 color = vec3(.245, .20, .16);
  if (uKind > 3.5) {
    float sweep = clamp(uFill, 0., 1.) * TAU;
    float a = mod(angle - uPhase, TAU);
    vec2 start = uRadii * vec2(cos(uPhase), sin(uPhase));
    vec2 end = uRadii * vec2(cos(uPhase + sweep), sin(uPhase + sweep));
    float arc = a <= sweep ? abs(offset) : min(length(vPoint - start), length(vPoint - end));
    float filled = uFill <= 0. ? 0. : cover(arc - uStroke * .5);
    float bevel = sqrt(max(0., 1. - pow(offset / (uStroke * .5), 2.)));
    vec3 track = mix(vec3(.72, .69, .68), vec3(.90, .88, .87), bevel);
    vec3 pink = mix(vec3(.76, .02, .59), vec3(1., .30, .84), bevel);
    color = mix(track, pink, filled);
    // A soft contact shadow and rounded caps share this one retained mesh draw.
    vec2 shadowPoint = vPoint - vec2(0., 2.5 * uScale);
    float shadowEdge = abs(length(shadowPoint / uRadii) - 1.) * min(uRadii.x, uRadii.y) - uStroke * .5;
    float shadow = .19 * exp(-pow(max(0., shadowEdge) / (2. * uScale), 2.));
    float body = cover(edge);
    float alpha = body + shadow * (1. - body);
    finalColor = vec4((color * body + vec3(.40, .29, .23) * shadow * (1. - body)) * vOpacity, alpha * vOpacity);
    return;
  }
  if (uKind < .5) {
    float tickAngle = floor((angle - uPhase) / (TAU / 12.) + .5) * (TAU / 12.) + uPhase;
    vec2 tickUnit = vec2(cos(tickAngle), sin(tickAngle));
    vec2 normal = normalize(tickUnit / uRadii);
    vec2 d = vPoint - tickUnit * uRadii;
    float tick = length(d - normal * clamp(dot(d, normal), -3.3, 3.3)) - uStroke * .5;
    edge = min(edge, tick);
  } else if (uKind < 1.5) {
    // Measure arc length in screen pixels, including foreshortening at the sides.
    // Sample the resting pattern along a shorter arc, anchored at the handle end.
    float span = TAU / 6.;
    float start = uPhase + span * (1. - uDashScale);
    float a = (mod(angle - start + 0.5 * TAU, TAU) - 0.5 * TAU) / uDashScale;
    float lengthPx = a / 6. * (tangentSpeed(uPhase) + 4. * tangentSpeed(uPhase + a * .5) + tangentSpeed(uPhase + a));
    float dash = abs(mod(lengthPx + 4.5, 9.) - 4.5) - 2.35;
    float cap = max(-a, a - span) * tangentSpeed(angle);
    edge = max(edge, max(dash, cap) * uDashScale);
  } else if (uKind < 2.5) {
    float sector = TAU / 8.;
    float a = mod(angle - uPhase, TAU);
    float gapDistance = min(mod(a, sector), sector - mod(a, sector)) * tangentSpeed(angle);
    edge = max(edge, .65 - gapDistance);
    color = floor(a / sector) < uFill ? vec3(1., .98, .86) : vec3(1., .78, .52);
  } else {
    float barX = max(abs(vPoint.x) - 3., abs(vPoint.y) - .72);
    float barY = max(abs(vPoint.y) - 3., abs(vPoint.x) - .72);
    float ink = max(cover(edge), cover(min(barX, barY)));
    color = mix(vec3(1., .94, .87), color, ink);
    edge = offset - uStroke * .5;
  }
  float alpha = cover(edge) * vOpacity;
  finalColor = vec4(color * alpha, alpha);
}`;

/** A retained annular strip in HUD coordinates. Radius changes move its vertices.
 * The shader measures stroke, ticks and spaces in CSS pixels at every resolution. */
export class RingMesh extends Mesh<MeshGeometry, Shader> {
  private readonly uniforms;
  private rx = -1;
  private ry = -1;
  private density = 0;
  constructor(private readonly kind: RingKind, private readonly widthPx: number) {
    const positions = new Float32Array((segments + 1) * 4);
    const indices = new Uint32Array(segments * 6);
    for (let i = 0; i < segments; i++) {
      const v = i * 2;
      indices.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
    }
    const geometry = new MeshGeometry({ positions, indices });
    const uniforms = new UniformGroup({
      uRadii: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
      uScale: { value: 1, type: 'f32' }, uStroke: { value: widthPx, type: 'f32' },
      uPhase: { value: 0, type: 'f32' }, uFill: { value: 0, type: 'f32' },
      uDashScale: { value: 1, type: 'f32' },
      uKind: { value: kinds[kind], type: 'f32' },
    });
    const shader = Shader.from({ gl: { vertex, fragment }, resources: { ringUniforms: uniforms } });
    super({ geometry, shader, label: kind + ' ring' });
    this.uniforms = uniforms;
    this.eventMode = 'none';
  }
  set dashScale(value: number) { this.uniforms.uniforms.uDashScale = value; }
  set fill(value: number) { this.uniforms.uniforms.uFill = value; this.uniforms.update(); }

  setRing(rx: number, ry: number, cssScale: number, phase = 0, fill = 0) {
    const u = this.uniforms.uniforms;
    u.uPhase = phase % (Math.PI * 2);
    u.uFill = fill;
    if (this.rx !== rx || this.ry !== ry || this.density !== cssScale) {
      this.rx = rx; this.ry = ry; this.density = cssScale;
      u.uScale = cssScale;
      u.uStroke = this.kind === 'progress' ? this.widthPx * cssScale : this.widthPx;
      u.uRadii[0] = Math.max(.01, rx * cssScale);
      u.uRadii[1] = Math.max(.01, ry * cssScale);
      const positions = this.geometry.positions;
      // Cover the analytic contour between chord endpoints, even at maximum zoom.
      const margin = (u.uStroke * .5 + (this.kind === 'progress' ? 6 * cssScale : this.kind === 'dial' ? 3.3 : 0) + 1.5) / cssScale;
      const extra = Math.max(rx, ry) * (1 / Math.cos(Math.PI / segments) - 1);
      for (let i = 0; i <= segments; i++) {
        const x = directions[i * 2], y = directions[i * 2 + 1];
        const nx = x / Math.max(rx, .01), ny = y / Math.max(ry, .01);
        const length = Math.hypot(nx, ny);
        const dx = nx / length, dy = ny / length;
        positions[4 * i] = rx * x + (margin + extra) * dx;
        positions[4 * i + 1] = ry * y + (margin + extra) * dy;
        const inward = Math.min(margin, Math.min(rx, ry) * .8);
        positions[4 * i + 2] = this.kind === 'handle' ? 0 : rx * x - inward * dx;
        positions[4 * i + 3] = this.kind === 'handle' ? 0 : ry * y - inward * dy;
      }
      this.geometry.getBuffer('aPosition').update();
    }
    this.uniforms.update();
  }
  override destroy() {
    const geometry = this.geometry, shader = this.shader;
    super.destroy();
    geometry.destroy(true);
    shader?.destroy();
  }
}
