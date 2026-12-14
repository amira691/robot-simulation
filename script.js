'use strict';

/* =====================================================================
   محاكاة روبوت ثلاثي الأبعاد — WebGL خام من غير أي مكتبات
   ---------------------------------------------------------------------
   ترتيب الملف:
    1) مكتبة المصفوفات 4×4
    2) الشيدرز
    3) شكل المكعب
    4) وصف الروبوت: المفاصل والمكعبات
    5) الخامات والألوان والأماكن
    6) إعداد WebGL
    7) الحالة (state)
    8) الحركات (animation clips) وخلطها
    9) الحركة الأمامية: من الزوايا للمصفوفات (Forward Kinematics)
   10) الحركة العكسية: من مكان الإيد للزوايا (Inverse Kinematics)
   11) المحاكاة: تخطيط المسار، الأوامر، خط الإنتاج، التصادم، الصوت
   12) الكاميرا والنور
   13) الرسم: المصنع، الانعكاس، التوهج، كاميرا الروبوت
   14) الاختيار بالماوس (Ray picking)
   15) الواجهة
   16) العرض التقديمي
   17) حلقة التشغيل
   ===================================================================== */


/* =====================================================================
   1) مكتبة المصفوفات 4×4
   ---------------------------------------------------------------------
   16 رقم بترتيب العمود (column-major): أول 4 أرقام هما العمود الأول.
   ده الترتيب اللي WebGL مستنيه، فمش محتاجين transpose.
   ===================================================================== */

function m4identity() {
  return [1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0,  0, 0, 0, 1];
}

// a × b معناها: طبّق b الأول وبعدين a. الضرب مش تبادلي.
function m4multiply(a, b) {
  const out = new Array(16);
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      out[col * 4 + row] =
        a[row]      * b[col * 4] +
        a[4 + row]  * b[col * 4 + 1] +
        a[8 + row]  * b[col * 4 + 2] +
        a[12 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

// ضرب أي عدد من المصفوفات من الشمال لليمين
function m4chain(...list) { return list.reduce(m4multiply); }

// الإزاحة: العمود الرابع فيه (x, y, z)
function m4translation(x, y, z) {
  return [1, 0, 0, 0,  0, 1, 0, 0,  0, 0, 1, 0,  x, y, z, 1];
}

// القياس: القطر فيه (x, y, z)
function m4scaling(x, y, z) {
  return [x, 0, 0, 0,  0, y, 0, 0,  0, 0, z, 0,  0, 0, 0, 1];
}

function m4rotationX(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [1, 0, 0, 0,  0, c, s, 0,  0, -s, c, 0,  0, 0, 0, 1];
}
function m4rotationY(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, 0, -s, 0,  0, 1, 0, 0,  s, 0, c, 0,  0, 0, 0, 1];
}
function m4rotationZ(a) {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, s, 0, 0,  -s, c, 0, 0,  0, 0, 1, 0,  0, 0, 0, 1];
}
const ROTATION = { x: m4rotationX, y: m4rotationY, z: m4rotationZ };

// المنظور: الصف الأخير بيحط ‎-z في w، والقسمة على w هي اللي بتصغّر البعيد
function m4perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0,  0, f, 0, 0,  0, 0, (far + near) * nf, -1,  0, 0, 2 * far * near * nf, 0];
}

// الإسقاط المتوازي: مفيش قسمة، فالحجم ثابت مهما بعد
function m4orthographic(halfW, halfH, near, far) {
  const nf = 1 / (near - far);
  return [1 / halfW, 0, 0, 0,  0, 1 / halfH, 0, 0,  0, 0, 2 * nf, 0,  0, 0, (far + near) * nf, 1];
}

// الكاميرا: بتحوّل العالم لمساحة العين
function m4lookAt(eye, center, up) {
  const z = v3normalize(v3sub(eye, center));
  const x = v3normalize(v3cross(up, z));
  const y = v3cross(z, x);
  return [
    x[0], y[0], z[0], 0,
    x[1], y[1], z[1], 0,
    x[2], y[2], z[2], 0,
    -v3dot(x, eye), -v3dot(y, eye), -v3dot(z, eye), 1
  ];
}

// المعكوس العام لمصفوفة 4×4 (بالمحددات الصغيرة 2×2)
function m4inverse(m) {
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = m;
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  const d = det ? 1 / det : 0;
  return [
    (a11 * b11 - a12 * b10 + a13 * b09) * d, (a02 * b10 - a01 * b11 - a03 * b09) * d,
    (a31 * b05 - a32 * b04 + a33 * b03) * d, (a22 * b04 - a21 * b05 - a23 * b03) * d,
    (a12 * b08 - a10 * b11 - a13 * b07) * d, (a00 * b11 - a02 * b08 + a03 * b07) * d,
    (a32 * b02 - a30 * b05 - a33 * b01) * d, (a20 * b05 - a22 * b02 + a23 * b01) * d,
    (a10 * b10 - a11 * b08 + a13 * b06) * d, (a01 * b08 - a00 * b10 - a03 * b06) * d,
    (a30 * b04 - a31 * b02 + a33 * b00) * d, (a21 * b02 - a20 * b04 - a23 * b00) * d,
    (a11 * b07 - a10 * b09 - a12 * b06) * d, (a00 * b09 - a01 * b07 + a02 * b06) * d,
    (a31 * b01 - a30 * b03 - a32 * b00) * d, (a20 * b03 - a21 * b01 + a22 * b00) * d
  ];
}

// مصفوفة × نقطة، مع القسمة على w
function m4point(m, p) {
  const w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return [0, 1, 2].map(i => (m[i] * p[0] + m[4 + i] * p[1] + m[8 + i] * p[2] + m[12 + i]) / w);
}

function v3sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function v3dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function v3cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function v3normalize(a) { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
// اقتراب ناعم مش بيتأثر بعدد الفريمات في الثانية
const approach = (v, target, rate, dt) => lerp(v, target, 1 - Math.exp(-rate * dt));


/* =====================================================================
   2) الشيدرز (GLSL ES 3.00)
   ===================================================================== */

// بيرسم أي مكعب. كل مكعب ليه مصفوفة ولون وخامة (attributes بتتغير كل instance).
// الرأس بيتسحب لجوه بمقدار الشطف، وبعدين يتزق ناحية الـ normal بنفس المقدار،
// فالحافة بتبقى مدوّرة. aBevel = 0 معناها مكعب صريح.
const VS_BOX = `#version 300 es
layout(location = 0) in vec3 aPosition;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in mat4 aModel;      // بتاخد الأماكن 2 و 3 و 4 و 5
layout(location = 6) in vec3 aColor;
layout(location = 7) in vec4 aMaterial;   // خشونة، معدن، توهج، تحديد
layout(location = 8) in vec4 aBevel;     // الشطف على كل محور، و w = فيه خطوط تجميع ولا لأ
uniform mat4 uViewProj, uLightViewProj;
out vec3 vNormal, vWorld;
out vec4 vLight;
flat out vec3 vColor;
flat out vec4 vMaterial;
flat out vec4 vSize;
out vec3 vLocal;
void main() {
  vec3 p = aPosition + (aNormal - sign(aPosition)) * aBevel.xyz;
  vec4 world = aModel * vec4(p, 1.0);
  // مصفوفة الـ normal: بنقسم كل عمود على طوله، فالقياس بيتشال ويفضل الدوران
  mat3 rotation = mat3(normalize(aModel[0].xyz), normalize(aModel[1].xyz), normalize(aModel[2].xyz));
  vNormal = rotation * aNormal;
  vWorld = world.xyz;
  vColor = aColor;
  vMaterial = aMaterial;
  vLocal = p;
  vSize = vec4(length(aModel[0].xyz), length(aModel[1].xyz), length(aModel[2].xyz), aBevel.w);
  // إزاحة بسيطة ناحية الـ normal عشان السطح ميعملش ضل على نفسه
  vLight = uLightViewProj * vec4(world.xyz + normalize(vNormal) * 0.045, 1.0);
  gl_Position = uViewProj * world;
}`;

const FS_DEPTH = `#version 300 es
precision mediump float;
void main() {}`;

// متوسط 9 قراءات من خريطة الضل، فحافة الضل تطلع ناعمة
const GLSL_SHADOW = `
uniform highp sampler2DShadow uShadow;
uniform float uShadowOn;
float shadowAt(vec4 l) {
  vec3 c = l.xyz * 0.5 + 0.5;
  if (uShadowOn < 0.5 || c.z > 1.0 || any(lessThan(c.xy, vec2(0.0))) || any(greaterThan(c.xy, vec2(1.0)))) return 1.0;
  float s = 0.0;
  for (int x = -1; x <= 1; x++)
    for (int y = -1; y <= 1; y++)
      s += texture(uShadow, vec3(c.xy + vec2(x, y) * 1.3 / 2048.0, c.z - 0.0012));
  return s / 9.0;
}`;

// إضاءة الأجزاء: شمس (Cook–Torrance) + سما وأرض + انعكاس بسيط + لمبات
const FS_BOX = `#version 300 es
precision highp float;
in vec3 vNormal, vWorld;
in vec4 vLight;
flat in vec3 vColor;
flat in vec4 vMaterial;
flat in vec4 vSize;
in vec3 vLocal;
uniform vec3 uEye, uSunDir, uSunColor, uSky, uGround, uFog;
uniform float uFade;
uniform int uMode;
out vec4 outColor;
${GLSL_SHADOW}
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  float rough = vMaterial.x, metal = vMaterial.y;
  vec3 n = normalize(vNormal);
  vec3 v = normalize(uEye - vWorld);
  float nv = max(dot(n, v), 0.001);

  if (uFade < 1.0 && vWorld.y < -0.01) discard; // اللي تحت الأرض ملوش انعكاس
  if (uMode == 4) { outColor = vec4(min(vColor * vMaterial.z * 0.8, vec3(1.0)), 1.0); return; } // التوهج بس
  if (uMode == 1) { outColor = vec4(pow(vColor, vec3(1.0 / 2.2)), 1.0); return; }                 // شبكة المثلثات
  if (uMode == 2) { outColor = vec4(n * 0.5 + 0.5, 1.0); return; }          // اتجاه الأوجه
  if (uMode == 3) {                                                         // العمق
    float d = clamp((length(uEye - vWorld) - 5.0) / 16.0, 0.0, 1.0);
    outColor = vec4(vec3(1.0 - d), 1.0); return;
  }

  // خطوط التجميع: حز رفيع على بُعد ثابت من حواف الوجه، مهما كان قياس المكعب
  vec3 base = vColor;
  if (vSize.w > 0.5) {
    vec3 e = (0.5 - abs(vLocal)) * vSize.xyz;
    float mid = e.x + e.y + e.z - max(e.x, max(e.y, e.z)) - min(e.x, min(e.y, e.z));
    float w = fwidth(mid) + 0.004;
    base *= 1.0 - 0.5 * (1.0 - smoothstep(w * 0.6, w * 1.6, abs(mid - 0.105)));
  }
  // الأجزاء القريبة من الأرض بيوصلها نور محيط أقل
  float ao = mix(0.5, 1.0, smoothstep(-0.2, 1.5, vWorld.y + n.y * 0.6));

  vec3 l = uSunDir, h = normalize(l + v);
  float nl = max(dot(n, l), 0.0), nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0);
  float a = rough * rough, a2 = a * a;
  float D = a2 / (3.14159 * pow(nh * nh * (a2 - 1.0) + 1.0, 2.0));
  float k = (rough + 1.0) * (rough + 1.0) / 8.0;
  float G = 1.0 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k) * 4.0);
  vec3 f0 = mix(vec3(0.04), base, metal);
  vec3 F = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);

  float sun = nl * shadowAt(vLight);
  vec3 diffuse = base * (1.0 - metal);
  vec3 color = (diffuse + D * G * F) * uSunColor * sun;

  // نور السما من فوق ونور الأرض المرتد من تحت
  vec3 ambient = mix(uGround, uSky, n.y * 0.5 + 0.5);
  color += diffuse * ambient * ao;

  // انعكاس وهمي: سما، أرض، وشريط إضاءة استوديو
  vec3 r = reflect(-v, n);
  vec3 env = mix(uGround, uSky, smoothstep(-0.3, 0.6, r.y));
  env += vec3(1.6) * smoothstep(0.55, 0.75, r.y) * smoothstep(0.95, 0.8, r.y) * (1.0 - rough);
  vec3 fr = f0 + (max(vec3(1.0 - rough), f0) - f0) * pow(1.0 - nv, 5.0);
  color += env * fr * (1.0 - rough * 0.6) * ao;

  color += vColor * vMaterial.z;
  color += vec3(1.0, 0.95, 0.8) * vMaterial.w * (0.1 + pow(1.0 - nv, 2.0));

  color = pow(aces(color), vec3(1.0 / 2.2));
  outColor = vec4(mix(uFog, color, uFade), 1.0);
}`;

// الأرض: بلاط المصنع + خطوط مدهونة + ضل + تعتيم تحت الأجسام + دايرة الهدف
const FS_FLOOR = `#version 300 es
precision highp float;
in vec3 vNormal, vWorld;
in vec4 vLight;
uniform vec3 uFloor, uLine, uFog, uTrim, uShade, uTarget, uPads[3], uBlobs[5];
uniform float uTime, uOpacity;
uniform int uMode;
out vec4 outColor;
${GLSL_SHADOW}
float grid(vec2 p, float w) {
  vec2 g = abs(fract(p - 0.5) - 0.5) / fwidth(p);
  return 1.0 - min(min(g.x, g.y) / w, 1.0);
}
// مسافة لحافة مستطيل: الأساس اللي بنرسم بيه أي خط مدهون
float box(vec2 p, vec2 h) { vec2 q = abs(p) - h; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }
float stroke(float d, float w) { float a = fwidth(d); return 1.0 - smoothstep(w - a, w + a, abs(d)); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 p = vWorld.xz;
  if (uMode == 1) { outColor = vec4(mix(uFog, uLine, grid(p, 1.1) * 0.7), 1.0); return; }
  if (uMode == 2) { outColor = vec4(normalize(vNormal) * 0.5 + 0.5, 1.0); return; }
  if (uMode == 3) { outColor = vec4(vec3(0.1), 1.0); return; }
  if (vNormal.y < 0.5) { outColor = vec4(uTrim * 0.8, 1.0); return; }

  // بلاطات كبيرة بدرجات متقاربة
  vec3 c = uFloor * (0.97 + 0.06 * hash(floor(p / 2.6 + 0.5)));
  c = mix(c, uLine, grid(p, 1.0) * 0.12);
  c = mix(c, uFloor * 0.72, grid(p / 2.6, 1.3) * 0.7);
  // إطار منطقة العمل والممر
  c = mix(c, uLine, stroke(box(p - vec2(2.2, 0.0), vec2(8.4, 10.2)), 0.05) * 0.9);
  c = mix(c, uLine, stroke(length(p) - 2.6, 0.03) * 0.45);
  // شريط تحذير قدام السيور
  float zone = step(box(p - vec2(-4.02, 0.0), vec2(0.16, 4.4)), 0.0);
  float stripe = smoothstep(0.45, 0.55, abs(fract((p.x + p.y) * 1.4) * 2.0 - 1.0));
  c = mix(c, mix(vec3(0.09, 0.12, 0.12), vec3(0.98, 0.72, 0.12), stripe), zone);
  for (int i = 0; i < 3; i++) c = mix(c, uLine, stroke(box(p - uPads[i].xy, vec2(uPads[i].z)), 0.04));

  if (uTarget.z > 0.0) {
    float t = length(p - uTarget.xy), r = 0.42 + 0.07 * sin(uTime * 5.0);
    float ring = smoothstep(0.07, 0.04, abs(t - r)) + smoothstep(0.12, 0.08, t);
    c = mix(c, vec3(1.0, 0.48, 0.2), clamp(ring, 0.0, 1.0) * uTarget.z);
  }
  c *= mix(uShade, vec3(1.0), shadowAt(vLight));
  float ao = 1.0;
  for (int i = 0; i < 5; i++) ao *= 1.0 - 0.45 * smoothstep(uBlobs[i].z * 1.35, uBlobs[i].z * 0.3, length(p - uBlobs[i].xy));
  ao *= mix(0.62, 1.0, smoothstep(0.0, 1.8, 13.0 - max(abs(p.x), abs(p.y)))); // جنب الحيطان
  outColor = vec4(c * ao, uOpacity);
}`;

// الـ blur: متوسط 9 نقط بأوزان جرس في اتجاه واحد
const VS_SCREEN = `#version 300 es
layout(location = 0) in vec3 aPosition;
out vec2 vUv;
void main() { vUv = aPosition.xy * 0.5 + 0.5; gl_Position = vec4(aPosition.xy, 0.0, 1.0); }`;
const FS_BLUR = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uImage;
uniform vec2 uStep;
out vec4 outColor;
void main() {
  vec3 c = texture(uImage, vUv).rgb * 0.227;
  c += (texture(uImage, vUv + uStep * 1.385).rgb + texture(uImage, vUv - uStep * 1.385).rgb) * 0.316;
  c += (texture(uImage, vUv + uStep * 3.231).rgb + texture(uImage, vUv - uStep * 3.231).rgb) * 0.0703;
  outColor = vec4(c, 1.0);
}`;
const FS_COMPOSE = `#version 300 es
precision mediump float;
in vec2 vUv;
uniform sampler2D uImage;
uniform float uStrength;
out vec4 outColor;
void main() {
  vec2 d = vUv - 0.5;
  outColor = vec4(texture(uImage, vUv).rgb * uStrength, 1.0 - 0.3 * smoothstep(0.25, 0.75, length(d)));
}`;

// الخلفية: مثلث واحد مغطي الشاشة، ولون كل بكسل من اتجاه الشعاع بتاعه
const VS_SKY = `#version 300 es
layout(location = 0) in vec3 aPosition;
uniform mat4 uInvViewProj;
out vec3 vNear, vFar;
void main() {
  vec4 a = uInvViewProj * vec4(aPosition.xy, -1.0, 1.0), b = uInvViewProj * vec4(aPosition.xy, 1.0, 1.0);
  vNear = a.xyz / a.w; vFar = b.xyz / b.w;
  gl_Position = vec4(aPosition.xy, 0.9999, 1.0);
}`;
const FS_SKY = `#version 300 es
precision highp float;
in vec3 vNear, vFar;
uniform vec3 uTop, uFog, uGlow, uSunDir;
uniform int uMode;
out vec4 outColor;
void main() {
  if (uMode == 3) { outColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 d = normalize(vFar - vNear);
  vec3 c = mix(uFog, uTop, smoothstep(0.0, 0.65, d.y));
  float s = max(dot(d, uSunDir), 0.0);
  c += uGlow * (pow(s, 6.0) * 0.5 + smoothstep(0.9965, 0.998, s)) * smoothstep(-0.02, 0.05, d.y);
  outColor = vec4(c, 1.0);
}`;


/* =====================================================================
   3) شكل المكعب
   ---------------------------------------------------------------------
   6 أوجه، وكل وجه شبكة صغيرة: جزء الحافة الشمال، الوجه المسطح، الحافة اليمين.
   كل الرؤوس مكانها ±0.5، والـ normal بتاعها هو اللي بيميل عند الحواف.
   ===================================================================== */

function buildCube(segments) {
  const positions = [], normals = [], triangles = [], lines = [];
  // زوايا الميل: من ‎-45° لصفر (الحافة الأولى) وبعدين من صفر لـ 45° (التانية)
  const steps = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i <= segments; i++) {
      const t = side < 0 ? -1 + i / segments : i / segments;
      steps.push({ side, slope: Math.tan(t * Math.PI / 4) });
    }
  }
  const n = steps.length;
  const axes = [[0, 1, 2], [1, 2, 0], [2, 0, 1]]; // (u, v, w) لكل اتجاه

  for (const [u, v, w] of axes) {
    for (const sign of [1, -1]) {
      const base = positions.length / 3;
      for (const b of steps) {
        for (const a of steps) {
          const p = [0, 0, 0], q = [0, 0, 0];
          p[u] = a.side / 2; p[v] = b.side / 2; p[w] = sign / 2;
          q[u] = a.slope; q[v] = b.slope; q[w] = sign;
          positions.push(...p);
          normals.push(...v3normalize(q));
        }
      }
      for (let j = 0; j < n - 1; j++) {
        for (let i = 0; i < n - 1; i++) {
          const a = base + j * n + i, b = a + 1, c = a + n, d = c + 1;
          // ترتيب الرؤوس عكس عقارب الساعة من بره، عشان الـ face culling
          if (sign > 0) triangles.push(a, b, d, a, d, c);
          else triangles.push(a, d, b, a, c, d);
          lines.push(a, b, a, c, a, d);
        }
      }
      for (let i = 0; i < n - 1; i++) {
        lines.push(base + (n - 1) * n + i, base + (n - 1) * n + i + 1);
        lines.push(base + i * n + n - 1, base + (i + 1) * n + n - 1);
      }
    }
  }
  return {
    positions: new Float32Array(positions), normals: new Float32Array(normals),
    triangles: new Uint16Array(triangles), lines: new Uint16Array(lines)
  };
}


/* =====================================================================
   4) وصف الروبوت
   ---------------------------------------------------------------------
   كل مفصل: أبوه، مكانه بالنسبة لأبوه، درجات الحرية (DOF)، والمكعبات بتاعته.
   المكعب: [مكان x,y,z, قياس x,y,z, خامة, نوع خاص]
   الروبوت بيبص ناحية ‎+z، فشماله هو ‎+x ويمينه هو ‎-x.
   ===================================================================== */

const NODES = [];
const NODE = {};
const DOF = {}; // كل درجات الحرية بالاسم، زي "shoulderL.swing"

function addNode(id, label, parent, pos, dofs, boxes, pickAs) {
  const node = {
    id, label, parent: parent && NODE[parent], pos, pickAs: pickAs || id,
    dofs: dofs.map(([name, text, axis, sign, min, max]) => {
      const key = name.includes('.') ? name : id + '.' + name;
      const dof = { key, name, text, axis, sign, min, max };
      if (text) DOF[key] = dof;
      return dof;
    }),
    parts: boxes.map(([x, y, z, sx, sy, sz, mat, tag]) => ({ t: [x, y, z], s: [sx, sy, sz], mat, tag, world: null })),
    world: m4identity(), T: m4identity(), R: m4identity()
  };
  NODES.push(node);
  NODE[id] = node;
}

addNode('pelvis', 'الحوض', null, [0, 2.13, 0], [], [
  [0, 0, 0, .98, .36, .56, 'dark'],
  [0, .02, .28, .34, .22, .08, 'accent'],
  [.42, -.02, 0, .2, .3, .62, 'shell'],
  [-.42, -.02, 0, .2, .3, .62, 'shell']
]);

addNode('waist', 'الوسط', 'pelvis', [0, .2, 0], [
  ['yaw', 'لفّ', 'y', 1, -60, 60],
  ['pitch', 'ميل لقدام', 'x', 1, -25, 50]
], [
  [0, .12, 0, .7, .34, .46, 'joint'],
  [0, .82, 0, 1.5, 1.1, .8, 'shell'],
  [0, .9, .4, 1.1, .66, .1, 'accent'],
  [0, .92, .45, .5, .5, .08, 'dark'],
  [0, .92, .49, .32, .32, .08, 'glow', 'core'],
  [-.3, .4, .4, .2, .06, .06, 'dark'],
  [0, .4, .4, .2, .06, .06, 'dark'],
  [.3, .4, .4, .2, .06, .06, 'dark'],
  [0, 1.4, 0, .84, .12, .62, 'dark'],
  [0, .86, -.52, 1.04, .82, .34, 'dark'],
  [0, 1.06, -.71, .6, .1, .06, 'accent'],
  [.28, .36, -.54, .28, .26, .28, 'metal'],
  [-.28, .36, -.54, .28, .26, .28, 'metal'],
  [.28, .22, -.54, .18, .06, .18, 'glow'],
  [-.28, .22, -.54, .18, .06, .18, 'glow'],
  [.62, 1.22, .41, .09, .09, .05, 'metal'],
  [-.62, 1.22, .41, .09, .09, .05, 'metal'],
  [.44, .16, .08, .1, .5, .1, 'metal'],
  [-.44, .16, .08, .1, .5, .1, 'metal'],
  [.76, .78, 0, .05, .5, .4, 'dark'],
  [-.76, .78, 0, .05, .5, .4, 'dark'],
  [0, .74, -.71, .6, .05, .05, 'glow']
]);

addNode('head', 'الرأس', 'waist', [0, 1.46, 0], [
  ['yaw', 'لفّ', 'y', 1, -80, 80],
  ['pitch', 'بصّة لتحت', 'x', 1, -35, 35]
], [
  [0, .06, 0, .36, .26, .36, 'joint'],
  [0, .63, 0, 1.18, .94, 1, 'shell'],
  [0, .72, .47, 1.02, .5, .12, 'dark'],
  [0, .95, .5, 1.04, .07, .08, 'accent'],
  [0, .24, .46, .62, .1, .12, 'joint'],
  [.71, .63, 0, .04, .22, .22, 'glow'],
  [-.71, .63, 0, .04, .22, .22, 'glow'],
  [.63, .63, 0, .14, .44, .44, 'accent'],
  [-.63, .63, 0, .14, .44, .44, 'accent'],
  [0, 1.12, -.05, .56, .08, .56, 'accent']
]);

// الأنتينا بتتهز لوحدها من حركة الروبوت (زنبرك)
addNode('antenna', 'الأنتينا', 'head', [.36, 1.1, -.2], [
  ['antenna.p', '', 'x', 1, -50, 50], ['antenna.r', '', 'z', 1, -50, 50]
], [
  [0, .24, 0, .06, .48, .06, 'metal'],
  [0, .52, 0, .15, .15, .15, 'glow']
], 'head');

// الأطراف متماثلة: نفس الوصف مرتين، وبنعكس إشارة x ومحوري Y و Z
for (const [side, m, name] of [['L', 1, 'الشمال'], ['R', -1, 'اليمين']]) {
  addNode('shoulder' + side, 'الكتف ' + name, 'waist', [.98 * m, 1.14, 0], [
    ['swing', 'قدام وورا', 'x', -1, -60, 180],
    ['raise', 'رفع على الجنب', 'z', m, -15, 170],
    ['twist', 'لفّ الدراع', 'y', m, -90, 90]
  ], [
    [0, 0, 0, .42, .42, .42, 'joint'],
    [.1 * m, .1, 0, .54, .42, .62, 'accent'],
    [.04 * m, -.5, 0, .34, .56, .36, 'shell'],
    [.12 * m, .33, 0, .34, .05, .4, 'dark'],
    [.04 * m, -.5, -.22, .1, .5, .07, 'metal']
  ]);
  addNode('elbow' + side, 'الكوع ' + name, 'shoulder' + side, [.04 * m, -.86, 0], [
    ['bend', 'ثني', 'x', -1, 0, 140]
  ], [
    [0, 0, 0, .3, .3, .32, 'joint'],
    [0, -.48, 0, .42, .64, .44, 'shell'],
    [.21 * m, -.48, 0, .05, .42, .2, 'accent'],
    [0, -.42, .22, .22, .3, .04, 'dark'],
    [0, -.68, .222, .24, .05, .03, 'glow']
  ]);
  addNode('wrist' + side, 'الإيد ' + name, 'elbow' + side, [0, -.86, 0], [
    ['twist', 'لفّ', 'y', m, -90, 90],
    ['grip', 'قفل الصوابع', null, 0, 0, 80]
  ], [
    [0, -.02, 0, .24, .12, .24, 'joint'],
    [0, -.18, 0, .34, .22, .36, 'dark']
  ]);
  addNode('fingers' + side, 'الصوابع', 'wrist' + side, [.12 * m, -.28, 0], [
    ['wrist' + side + '.grip', '', 'z', -m, 0, 80]
  ], [
    [0, -.11, .12, .1, .24, .09, 'joint'],
    [0, -.12, 0, .1, .26, .09, 'joint'],
    [0, -.11, -.12, .1, .24, .09, 'joint']
  ], 'wrist' + side);
  addNode('thumb' + side, 'الصباع الكبير', 'wrist' + side, [-.12 * m, -.28, .06], [
    ['wrist' + side + '.grip', '', 'z', m, 0, 80]
  ], [
    [0, -.09, 0, .1, .2, .12, 'joint']
  ], 'wrist' + side);
}

for (const [side, m, name] of [['L', 1, 'الشمال'], ['R', -1, 'اليمين']]) {
  addNode('hip' + side, 'الفخذ ' + name, 'pelvis', [.34 * m, -.12, 0], [
    ['swing', 'قدام وورا', 'x', -1, -50, 110],
    ['spread', 'فتح على الجنب', 'z', m, -5, 45]
  ], [
    [0, 0, 0, .36, .36, .4, 'joint'],
    [0, -.46, 0, .42, .6, .46, 'shell'],
    [.2 * m, -.4, 0, .06, .3, .24, 'accent'],
    [.2 * m, 0, 0, .06, .18, .18, 'metal']
  ]);
  addNode('knee' + side, 'الركبة ' + name, 'hip' + side, [0, -.88, 0], [
    ['bend', 'ثني', 'x', 1, 0, 135]
  ], [
    [0, 0, 0, .34, .32, .34, 'joint'],
    [0, 0, .2, .32, .32, .12, 'accent'],
    [0, -.45, 0, .46, .62, .5, 'shell'],
    [0, -.45, .25, .2, .36, .05, 'dark'],
    [0, -.42, -.27, .12, .5, .07, 'metal']
  ]);
  addNode('ankle' + side, 'القدم ' + name, 'knee' + side, [0, -.86, 0], [
    ['pitch', 'رفع المشط', 'x', -1, -40, 45]
  ], [
    [0, 0, 0, .28, .2, .3, 'joint'],
    [0, -.16, .12, .52, .22, .88, 'dark'],
    [0, -.14, .5, .46, .17, .16, 'accent'],
    [0, -.12, -.33, .32, .2, .08, 'accent']
  ]);
}

const ROBOT_CUBES = NODES.reduce((sum, n) => sum + n.parts.length, 0);


/* =====================================================================
   5) الخامات والألوان والأماكن
   ===================================================================== */

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
// الألوان مكتوبة زي ما بنشوفها، والإضاءة بتتحسب في المساحة الخطية
const linear = h => hex(h).map(c => Math.pow(c, 2.2));

const MATERIALS = {
  shell:  { rough: .38, metal: 0,   emit: 0 },
  accent: { rough: .34, metal: 0,   emit: 0 },
  dark:   { rough: .45, metal: .1,  emit: 0 },
  joint:  { rough: .5,  metal: .55, emit: 0 },
  metal:  { rough: .28, metal: .9,  emit: 0 },
  glow:   { rough: .5,  metal: 0,   emit: 1.7 },
  flat:   { rough: .6,  metal: 0,   emit: 0 }
};

const SKINS = {
  orange: { label: 'برتقالي', shell: '#f2efe9', accent: '#f4540e', dark: '#20262b', joint: '#6b7378', metal: '#aab2b6', glow: '#6ff5ea' },
  navy:   { label: 'كحلي',    shell: '#dfe7ee', accent: '#1c3f78', dark: '#131b28', joint: '#5f6b7c', metal: '#aab4c2', glow: '#ffd25a' },
  red:    { label: 'أحمر',    shell: '#c9201f', accent: '#f3c13a', dark: '#2a1413', joint: '#705a52', metal: '#c8b184', glow: '#bff3ff' },
  black:  { label: 'أسود',    shell: '#2b2f33', accent: '#e8e4da', dark: '#0f1113', joint: '#565c61', metal: '#8d959a', glow: '#ff5a3c' }
};

const ENVS = {
  studio: {
    label: 'استوديو', top: '#0f5a56', fog: '#3f9d93', floor: '#4ba99f', line: '#d3f2ec', wall: '#2f8a82', trim: '#123f40', lamp: '#eafff8', bloom: .5, shade: [.42, .55, .58],
    sun: [1.55, 1.46, 1.32], sky: [.34, .42, .44], ground: [.1, .2, .19], glow: [0, 0, 0], az: 38, el: 52
  },
  sunset: {
    label: 'غروب', top: '#6d3563', fog: '#e8935f', floor: '#c9785a', line: '#ffe0c2', wall: '#a5563f', trim: '#4a2438', lamp: '#ffd9a0', bloom: .75, shade: [.5, .4, .52],
    sun: [2.2, 1.25, .7], sky: [.36, .27, .36], ground: [.24, .14, .1], glow: [.6, .34, .1], az: -152, el: 16
  },
  night: {
    label: 'ليل', top: '#060b1e', fog: '#16264a', floor: '#2c446c', line: '#9db8e6', wall: '#263f6b', trim: '#0f1c38', lamp: '#bfe0ff', bloom: 1.1, shade: [.45, .48, .6],
    sun: [.6, .74, 1.05], sky: [.1, .14, .24], ground: [.04, .06, .1], glow: [.75, .8, .85], az: 150, el: 30
  }
};

const MODES = [['مجسّم بالإضاءة', 0], ['الشبكة', 1], ['اتجاه الأوجه', 2], ['العمق', 3]];

const CRATE_COLORS = [
  { id: 'red', label: 'الأحمر', hex: '#e0342f' },
  { id: 'yellow', label: 'الأصفر', hex: '#ffc629' },
  { id: 'blue', label: 'الأزرق', hex: '#2d5fe0' }
];
const CRATE = { w: 1.26, h: 1.0, d: 1.0 };


/* =====================================================================
   6) إعداد WebGL
   ===================================================================== */

const $ = id => document.getElementById(id);
const canvas = $('glcanvas');
const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, stencil: true });

if (!gl) {
  $('fatal').hidden = false;
  $('fatal').textContent = 'المتصفح ده مش بيدعم WebGL 2. افتحي المشروع على كروم أو إيدج أو فايرفوكس حديث.';
  throw new Error('WebGL 2 is not available');
}

function createProgram(vertexSource, fragmentSource) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('خطأ في الشيدر: ' + gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('خطأ في ربط البرنامج: ' + gl.getProgramInfoLog(program));
  // بنجمع أماكن كل الـ uniforms مرة واحدة بالاسم
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(program, i);
    u[name.replace('[0]', '')] = gl.getUniformLocation(program, name);
  }
  return { program, u };
}

const boxProgram = createProgram(VS_BOX, FS_BOX);
const floorProgram = createProgram(VS_BOX, FS_FLOOR);
const depthProgram = createProgram(VS_BOX, FS_DEPTH);
const skyProgram = createProgram(VS_SKY, FS_SKY);
const blurProgram = createProgram(VS_SCREEN, FS_BLUR);
const composeProgram = createProgram(VS_SCREEN, FS_COMPOSE);

function createBuffer(target, data) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(target, buffer);
  gl.bufferData(target, data, gl.STATIC_DRAW);
  return buffer;
}

// المكعب الوحيد اللي على كارت الشاشة: كل الأجزاء بتترسم منه
const cube = buildCube(2);
const positionBuffer = createBuffer(gl.ARRAY_BUFFER, cube.positions);
const normalBuffer = createBuffer(gl.ARRAY_BUFFER, cube.normals);
const triangleBuffer = createBuffer(gl.ELEMENT_ARRAY_BUFFER, cube.triangles);
const lineBuffer = createBuffer(gl.ELEMENT_ARRAY_BUFFER, cube.lines);

/* مجموعة مكعبات بتترسم بأمر واحد (Instancing).
   بنكتب لكل مكعب 27 رقم: مصفوفة الموديل 16 + اللون 3 + الخامة 4 + الشطف 3 + الخطوط 1،
   ونبعتهم مرة واحدة في الفريم، وكارت الشاشة بيكرر المكعب لوحده. */
const FLOATS = 27;
class CubeBatch {
  constructor(capacity) {
    this.data = new Float32Array(capacity * FLOATS);
    this.count = 0;
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    for (const [location, buffer] of [[0, positionBuffer], [1, normalBuffer]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0);
    }
    this.buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (const [location, size, offset] of [[2, 4, 0], [3, 4, 4], [4, 4, 8], [5, 4, 12], [6, 3, 16], [7, 4, 19], [8, 4, 23]]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, FLOATS * 4, offset * 4);
      gl.vertexAttribDivisor(location, 1); // القيمة بتتغير كل مكعب مش كل رأس
    }
    gl.bindVertexArray(null);
  }
  clear() { this.count = 0; }
  add(model, size, radius, color, material, emit = 0, select = 0, panel = 0) {
    const d = this.data, o = this.count++ * FLOATS;
    d.set(model, o);
    d.set(color, o + 16);
    d[o + 19] = material.rough; d[o + 20] = material.metal; d[o + 21] = emit; d[o + 22] = select;
    // الشطف بالوحدات الحقيقية مقسوم على القياس، فالحافة متتمطش مع المكعب
    const r = Math.min(radius * state.bevel, Math.min(size[0], size[1], size[2]) * .499);
    d[o + 23] = r / size[0]; d[o + 24] = r / size[1]; d[o + 25] = r / size[2]; d[o + 26] = panel;
  }
  upload() {
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.count * FLOATS);
  }
  draw(wireframe) {
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, wireframe ? lineBuffer : triangleBuffer);
    gl.drawElementsInstanced(wireframe ? gl.LINES : gl.TRIANGLES, wireframe ? cube.lines.length : cube.triangles.length, gl.UNSIGNED_SHORT, 0, this.count);
  }
}

const skyVao = gl.createVertexArray();
gl.bindVertexArray(skyVao);
createBuffer(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]));
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

// خريطة الضل: صورة عمق بس، من مكان الشمس
const SHADOW_SIZE = 2048;
const shadowTexture = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, shadowTexture);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, SHADOW_SIZE, SHADOW_SIZE, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
const shadowFramebuffer = gl.createFramebuffer();
gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFramebuffer);
gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTexture, 0);
gl.drawBuffers([gl.NONE]);
gl.readBuffer(gl.NONE);
gl.bindFramebuffer(gl.FRAMEBUFFER, null);

gl.enable(gl.DEPTH_TEST);
gl.enable(gl.CULL_FACE);
gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);


/* =====================================================================
   7) الحالة (state)
   ===================================================================== */

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

const state = {
  // الروبوت في العالم
  x: 0, z: 0, yaw: 0, speed: 0, scale: 1, scaleNow: 1, y: 0,
  // الحركة
  action: 'idle', actionTime: 0, patrol: null, phase: 0, time: 0,
  carry: 0, crouch: 0,
  manual: {},      // الزوايا اللي المستخدمة بتظبطها بالسلايدر
  manualNow: {},   // نفس الزوايا بس بتتحرك بنعومة ناحيتها
  // العرض
  selected: 'shoulderR', env: 'studio', skin: 'orange', mode: 0,
  bevel: 1, explode: 0, explodeNow: REDUCED ? 0 : 1.3,
  sunAz: ENVS.studio.az, sunEl: ENVS.studio.el,
  gizmo: true, ortho: false, shadows: true, reflect: true, bloom: true, pov: innerWidth > 1080, spin: false, sound: false,
  // خط الإنتاج
  endless: false, delivered: 0, beltTime: 0
};

const keys = new Set();       // الأزرار المضغوطة حاليًا
let queue = [];               // أوامر الروبوت بالترتيب
let held = null;              // الصندوق اللي في إيده
let missionOn = false;
let statusText = '';
let doneText = '';              // رسالة نهاية المهمة، بتفضل لحد الأمر الجاي

const crates = CRATE_COLORS.map(c => ({ ...c, x: 0, y: 0, z: 0, yaw: 0, hold: 0, belt: 1, sink: 0, rest: 0, lane: 0, world: m4identity() }));
const pads = CRATE_COLORS.map((c, i) => ({ ...c, x: 5.4, z: (i - 1) * 2.9 }));

function resetCrates() {
  const order = [1, 2, 0]; // مش قصاد منصاتهم، عشان المهمة تبان
  crates.forEach((c, i) => Object.assign(c, { x: -5.2, y: 0, z: (order[i] - 1) * 2.9, yaw: 0, hold: 0, belt: 1, sink: 0, rest: 0, lane: order[i] }));
  held = null;
}
resetCrates();


/* =====================================================================
   8) الحركات
   ---------------------------------------------------------------------
   كل حركة دالة بتاخد الزمن وبترجّع زوايا بالدرجات. اللي مش مذكور = صفر.
   lift = ارتفاع عن الأرض (للقفز).
   ===================================================================== */

const sin = Math.sin, cos = Math.cos, abs = Math.abs;

// الاتنين زي بعض
const both = (joint, name, value) => ({ [joint + 'L.' + name]: value, [joint + 'R.' + name]: value });

// نزول متوازن: القدم بتفضل مسطحة لأن الكاحل = الركبة - الفخذ
function squatLegs(k) {
  return { ...both('hip', 'swing', 72 * k), ...both('knee', 'bend', 112 * k), ...both('ankle', 'pitch', 40 * k) };
}

// المشي والجري نفس المعادلات بأرقام مختلفة
function gait(ph, hip, knee, arm, elbow, lean) {
  const leg = (p) => {
    const h = hip * sin(p) + hip * .12;
    const k = 8 + knee * Math.max(0, cos(p));           // الركبة بتتني والرجل رايحة لقدام بس
    return [h, k, clamp((k - h) * .9, -35, 40)];
  };
  const [hl, kl, al] = leg(ph), [hr, kr, ar] = leg(ph + Math.PI);
  return {
    'hipL.swing': hl, 'kneeL.bend': kl, 'ankleL.pitch': al,
    'hipR.swing': hr, 'kneeR.bend': kr, 'ankleR.pitch': ar,
    'shoulderL.swing': -arm * sin(ph), 'shoulderR.swing': arm * sin(ph),
    ...both('elbow', 'bend', elbow), ...both('shoulder', 'raise', 6), ...both('wrist', 'grip', 30),
    'waist.yaw': 7 * sin(ph), 'head.yaw': -7 * sin(ph), 'waist.pitch': lean, 'head.pitch': -lean * .6
  };
}

const CLIPS = {
  idle: { label: 'وقوف', pose: t => ({
    'waist.pitch': 1 + sin(t * 1.7), 'head.yaw': 10 * sin(t * .45) * sin(t * .21), 'head.pitch': 2 * sin(t * .8),
    ...both('shoulder', 'raise', 7 + 1.2 * sin(t * 1.7)), ...both('elbow', 'bend', 14), ...both('wrist', 'grip', 18),
    ...both('hip', 'spread', 3)
  }) },
  walk: { label: 'مشي', pose: () => gait(state.phase, 25, 48, 28, 22, 3) },
  run: { label: 'جري', pose: () => gait(state.phase, 40, 88, 48, 82, 13) },
  wave: { label: 'تحية', pose: t => ({
    'shoulderR.raise': 96, 'shoulderR.twist': 90, 'elbowR.bend': 82 + 24 * sin(t * 7), 'wristR.twist': 90,
    'shoulderL.raise': 8, 'elbowL.bend': 16, 'head.yaw': -14, 'waist.yaw': -6, 'head.pitch': -5 + 3 * sin(t * 3.5),
    ...both('hip', 'spread', 3)
  }) },
  dance: { label: 'رقص', pose: t => {
    const b = t * Math.PI * 2, s = sin(b), k = .16 + .16 * abs(sin(b)), slow = sin(b / 4);
    return {
      ...squatLegs(k), ...both('hip', 'spread', 9),
      'waist.yaw': 26 * sin(b / 2), 'head.yaw': -26 * sin(b / 2), 'head.pitch': 9 * abs(s), 'waist.pitch': 4,
      'shoulderL.raise': 55 + 50 * slow, 'shoulderR.raise': 55 - 50 * slow,
      ...both('shoulder', 'twist', 90), 'elbowL.bend': 70 + 35 * s, 'elbowR.bend': 70 - 35 * s, ...both('wrist', 'grip', 50)
    };
  } },
  jump: { label: 'قفز', length: 1.5, pose: t => {
    const p = t / 1.5, air = clamp((p - .3) / .42, 0, 1);
    const dip = smooth(p / .18) * (1 - smooth((p - .22) / .08));                       // قبل القفزة
    const land = smooth((p - .7) / .06) * (1 - smooth((p - .78) / .2));                // بعد النزول
    const up = sin(air * Math.PI);
    return {
      ...squatLegs(clamp(.75 * dip + .6 * land + .4 * up * up, 0, 1)), lift: 2.1 * 4 * air * (1 - air),
      'waist.pitch': 24 * dip + 18 * land, ...both('shoulder', 'swing', -45 * dip + 165 * up),
      ...both('shoulder', 'raise', 8 + 12 * up), ...both('elbow', 'bend', 20), ...both('wrist', 'grip', 60)
    };
  } },
  squat: { label: 'سكوات', pose: t => {
    const k = (1 - cos(t * 2.6)) / 2;
    return { ...squatLegs(k), 'waist.pitch': 24 * k, 'head.pitch': -18 * k, ...both('shoulder', 'swing', 10 + 80 * k), ...both('elbow', 'bend', 10), ...both('hip', 'spread', 8) };
  } },
  flex: { label: 'استعراض', pose: t => {
    const k = .5 + .5 * sin(t * 2.2);
    return { ...both('shoulder', 'raise', 84 + 8 * k), ...both('shoulder', 'twist', 90), ...both('elbow', 'bend', 85 + 42 * k), ...both('wrist', 'grip', 80), 'waist.yaw': 22 * sin(t * .8), 'head.yaw': 24 * sin(t * .8), ...both('hip', 'spread', 12), 'waist.pitch': -4 };
  } },
  studio: { label: 'حركتي', hidden: true, pose: t => studioPose(t) }
};

// أوزان الخلط: كل حركة ليها وزن بيقرب من 1 أو 0 بالتدريج
const weights = Object.fromEntries(Object.keys(CLIPS).map(k => [k, k === 'idle' ? 1 : 0]));

const CARRY_ARMS = { ...both('shoulder', 'swing', 36), ...both('shoulder', 'raise', -8), ...both('shoulder', 'twist', 0), ...both('elbow', 'bend', 50), ...both('wrist', 'twist', 0), ...both('wrist', 'grip', 6) };
const CROUCH = { ...squatLegs(1), 'waist.pitch': 34, 'head.pitch': -6, 'waist.yaw': 0, 'head.yaw': 0 };

// وضعيات ثابتة بتتحط في السلايدرز
const POSES = [
  ['عادي', {}],
  ['حرف T', both('shoulder', 'raise', 83)],
  ['نصر', { ...both('shoulder', 'raise', 140), ...both('elbow', 'bend', 8), ...both('wrist', 'grip', 60), 'head.pitch': -18, ...both('hip', 'spread', 9) }],
  ['بطل', { ...both('shoulder', 'raise', 38), ...both('shoulder', 'twist', -90), ...both('elbow', 'bend', 78), ...both('wrist', 'grip', 62), ...both('hip', 'spread', 10), 'head.yaw': 22, 'head.pitch': -6 }],
  ['تفكير', { 'shoulderR.swing': 52, 'shoulderR.raise': -15, 'elbowR.bend': 122, 'wristR.grip': 60, 'shoulderL.swing': 34, 'shoulderL.twist': -70, 'elbowL.bend': 72, 'head.pitch': 14, 'head.yaw': -16, 'waist.pitch': 4 }],
  ['ركوع', { 'hipL.swing': 82, 'kneeL.bend': 88, 'ankleL.pitch': 6, 'hipR.swing': -8, 'kneeR.bend': 96, 'ankleR.pitch': -14, 'shoulderR.swing': 70, 'elbowR.bend': 20, 'head.pitch': 12 }]
];

// ---------- استوديو الحركة (keyframes) ----------
const FRAME_STORE = 'robot3d.frames.v1';
let frames = [POSES[1][1], POSES[2][1], POSES[3][1]].map(p => ({ ...p }));
let frameTime = .9; // ثواني بين كل وضعيتين
try {
  const saved = JSON.parse(localStorage.getItem(FRAME_STORE));
  if (Array.isArray(saved)) {
    frames = saved.map(f => Object.fromEntries(Object.entries(f).filter(([k, v]) => DOF[k] && Number.isFinite(v))));
  }
} catch (e) { /* التخزين مقفول: نكمل بالأمثلة */ }
function saveFrames() { try { localStorage.setItem(FRAME_STORE, JSON.stringify(frames)); } catch (e) { /* عادي */ } }

let frameIndex = -1;
function studioPose(t) {
  if (!frames.length) return {};
  const f = t / frameTime, i = Math.floor(f) % frames.length;
  const a = frames[i], b = frames[(i + 1) % frames.length], k = smooth((f % 1) * 1.25);
  frameIndex = i;
  const out = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) out[key] = lerp(a[key] || 0, b[key] || 0, k);
  return out;
}

let pose = {}; // الوضعية النهائية في الفريم الحالي

function updatePose(dt) {
  state.actionTime += dt;
  const clip = CLIPS[state.action];
  if (clip.length && state.actionTime > clip.length) state.action = 'idle';

  // الوزن المستهدف: السرعة بتحدد المشي والجري، والباقي للحركة المختارة
  const moving = clamp(state.speed / .9, 0, 1), running = smooth((state.speed - 2.8) / 1.4);
  const target = { walk: moving * (1 - running), run: moving * running };
  target[state.action] = (target[state.action] || 0) + (1 - moving);

  let total = 0;
  for (const k in weights) { weights[k] = approach(weights[k], target[k] || 0, 9, dt); total += weights[k]; }

  const out = { lift: 0 };
  for (const k in weights) {
    const w = weights[k] / total;
    if (w < .002) continue;
    const p = CLIPS[k].pose(k === state.action ? state.actionTime : state.time);
    for (const key in p) out[key] = (out[key] || 0) + p[key] * w;
  }

  // طبقات فوق الحركة: الانحناء، وبعده مسك الصندوق
  const cr = smooth(state.crouch), ca = smooth(state.carry);
  for (const key in CROUCH) out[key] = lerp(out[key] || 0, CROUCH[key], cr);
  for (const key in CARRY_ARMS) out[key] = lerp(out[key] || 0, CARRY_ARMS[key], ca);
  const gripped = held || (busy() && queue[0].crate);
  if (ca > 0 && gripped) gripCrate(out, gripped, ca);

  // زوايا السلايدر بتتجمع على الحركة، والناتج ميعديش حدود المفصل
  for (const key in DOF) {
    state.manualNow[key] = approach(state.manualNow[key] || 0, state.manual[key] || 0, 14, dt);
    out[key] = clamp((out[key] || 0) + state.manualNow[key], DOF[key].min, DOF[key].max);
  }

  updateAntenna(out, dt);
  pose = out;
}

// الأنتينا زنبرك: بتتأخر عن الراس لما يتسارع أو يلف
const spring = { p: 0, r: 0, vp: 0, vr: 0, lastSpeed: 0, lastYaw: 0, lastLift: 0 };
function updateAntenna(out, dt) {
  if (!dt) return;
  const yaw = state.yaw + ((out['head.yaw'] || 0) + (out['waist.yaw'] || 0)) * RAD;
  const push = (state.speed - spring.lastSpeed) * -60 + (out.lift - spring.lastLift) * 140;
  const turn = wrapAngle(yaw - spring.lastYaw) * 260;
  Object.assign(spring, { lastSpeed: state.speed, lastYaw: yaw, lastLift: out.lift });
  spring.vp += (-160 * spring.p - 7 * spring.vp) * dt + push;
  spring.vr += (-160 * spring.r - 7 * spring.vr) * dt + turn;
  spring.p = clamp(spring.p + spring.vp * dt, -50, 50);
  spring.r = clamp(spring.r + spring.vr * dt, -50, 50);
  out['antenna.p'] = spring.p;
  out['antenna.r'] = spring.r;
}


/* =====================================================================
   9) الحركة الأمامية (Forward Kinematics)
   ---------------------------------------------------------------------
   World(المفصل) = World(الأب) × T × R
   World(المكعب) = World(المفصل) × T × S
   ===================================================================== */

function updateMatrices() {
  const spread = 1 + state.explodeNow, sc = state.scaleNow;
  const root = m4chain(m4translation(state.x, 0, state.z), m4rotationY(state.yaw), m4scaling(sc, sc, sc));
  let lowest = Infinity;

  for (const n of NODES) {
    n.T = m4translation(n.pos[0] * spread, n.pos[1] * spread, n.pos[2] * spread);
    n.R = m4identity();
    for (const d of n.dofs) {
      if (d.axis) n.R = m4multiply(n.R, ROTATION[d.axis](d.sign * (pose[d.key] || 0) * RAD));
    }
    n.world = m4chain(n.parent ? n.parent.world : root, n.T, n.R);

    for (const p of n.parts) {
      p.world = m4chain(n.world, m4translation(p.t[0] * spread, p.t[1] * spread, p.t[2] * spread), m4scaling(...p.s));
      // أوطى نقطة في المكعب = مركزه ناقص نص مجموع امتداد محاوره على Y
      const w = p.world;
      lowest = Math.min(lowest, w[13] - (abs(w[1]) + abs(w[5]) + abs(w[9])) / 2);
    }
  }

  // نرفع أو ننزّل الروبوت كله عشان أوطى نقطة تلمس الأرض في أي وضعية
  state.y = -lowest + (pose.lift || 0) * sc;
  for (const n of NODES) {
    n.world[13] += state.y;
    for (const p of n.parts) p.world[13] += state.y;
  }

  // الصندوق المشيول أبوه الوسط، والباقي أبوهم الأرض، وبينهم انتقال ناعم
  for (const c of crates) {
    const k = smooth(c.hold);
    let pos = [c.x, c.y + CRATE.h / 2, c.z], yaw = c.yaw;
    if (k > 0) {
      const h = m4point(NODE.waist.world, [0, .36, 1.42]);
      pos = pos.map((v, i) => lerp(v, h[i], k));
      const m = NODE.waist.world;
      yaw += wrapAngle(Math.atan2(m[8], m[10]) - yaw) * k;
    }
    c.world = m4multiply(m4translation(...pos), m4rotationY(yaw));
  }
}


/* =====================================================================
   10) الحركة العكسية (Inverse Kinematics)
   ---------------------------------------------------------------------
   الحركة الأمامية: عندنا الزوايا وعايزين مكان الإيد.
   الحركة العكسية: عندنا مكان الإيد المطلوب وعايزين الزوايا.
   بنحلها بالتكرار: نقيس كل زاوية بتحرّك الإيد قد إيه (Jacobian)، ونعدّل
   الزوايا الأربعة ناحية الهدف، ونعيد لحد ما نوصل (Damped Least Squares).
   ===================================================================== */

const ARM_KEYS = side => ['shoulder' + side + '.swing', 'shoulder' + side + '.raise', 'shoulder' + side + '.twist', 'elbow' + side + '.bend'];

// مكان كف الإيد بالنسبة لمفصل الوسط، من زوايا الدراع الأربعة
function palmPosition(side, angles) {
  const shoulder = NODE['shoulder' + side], elbow = NODE['elbow' + side];
  let m = m4translation(...shoulder.pos), i = 0;
  for (const node of [shoulder, elbow]) {
    if (node === elbow) m = m4multiply(m, m4translation(...elbow.pos));
    for (const d of node.dofs) m = m4multiply(m, ROTATION[d.axis](d.sign * angles[i++] * RAD));
  }
  return m4point(m, [0, -1.1, 0]);
}

// target بالنسبة للوسط، و angles زوايا البداية بالدرجات
function solveArm(side, target, angles, iterations = 10) {
  const dofs = ARM_KEYS(side).map(k => DOF[k]);
  let a = angles.map((v, i) => clamp(v, dofs[i].min, dofs[i].max));
  for (let n = 0; n < iterations; n++) {
    const p = palmPosition(side, a), error = v3sub(target, p);
    if (Math.hypot(...error) < .004) break;
    // أعمدة الـ Jacobian: فرق مكان الإيد لما كل زاوية تزيد درجة واحدة
    const J = a.map((v, i) => v3sub(palmPosition(side, a.map((w, j) => j === i ? w + 1 : w)), p));
    // (J·Jᵀ + λI) مصفوفة 3×3، بنحطها جوه 4×4 ونستخدم نفس دالة المعكوس
    const A = m4identity();
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      A[c * 4 + r] = J.reduce((s, j) => s + j[r] * j[c], 0) + (r === c ? .00006 : 0);
    }
    const y = m4point(m4inverse(A), error);
    a = a.map((v, i) => clamp(v + clamp(v3dot(J[i], y), -18, 18), dofs[i].min, dofs[i].max));
  }
  return a;
}

// الحل بالتكرار ممكن يعلق عند حدود مفصل. لو الناتج بعيد عن الهدف بنجرب
// بدايات تانية وناخد الأحسن، بشرط يكون أحسن بفرق واضح عشان الدراع متنطش.
const ARM_SEEDS = [[20, 20, 0, 40], [90, 10, 0, 40], [150, 20, 0, 30], [0, 90, 80, 60], [0, 90, -80, 60], [60, 60, 60, 90], [-40, 40, 0, 30], [40, 10, -70, 100], [0, 140, 0, 40]];
function solveArmBest(side, target, angles) {
  const miss = a => Math.hypot(...v3sub(target, palmPosition(side, a)));
  let best = solveArm(side, target, angles, 14), error = miss(best);
  if (error < .06) return best;
  for (const seed of ARM_SEEDS) {
    const a = solveArm(side, target, seed, 24), e = miss(a);
    if (e < error - .06) { best = a; error = e; }
  }
  return best;
}

// المستخدم بيسحب الإيد: بنحوّل الهدف لزوايا ونحطها في السلايدرز
const drag = { side: null, target: [0, 0, 0] };
function reachTo(side, worldTarget) {
  const keys = ARM_KEYS(side), local = m4point(m4inverse(NODE.waist.world), worldTarget);
  const solved = solveArmBest(side, local, keys.map(k => pose[k] || 0));
  keys.forEach((k, i) => {
    const base = (pose[k] || 0) - (state.manualNow[k] || 0); // نصيب الحركة الجاهزة من الزاوية
    state.manual[k] = Math.round(solved[i] - base);
  });
}

// وهو شايل الصندوق: كل كف بيتثبّت على جنب الصندوق بالحركة العكسية
function gripCrate(out, crate, weight) {
  const inverse = m4inverse(NODE.waist.world);
  for (const [side, m] of [['L', 1], ['R', -1]]) {
    const target = m4point(inverse, m4point(crate.world, [m * (CRATE.w / 2 + .17 * state.scaleNow), -.04, 0]));
    const keys = ARM_KEYS(side), solved = solveArm(side, target, keys.map(k => CARRY_ARMS[k]), 8);
    keys.forEach((k, i) => { out[k] = lerp(out[k] || 0, solved[i], weight); });
  }
}


/* =====================================================================
   11) المحاكاة
   ===================================================================== */

const WALK = 2.3, RUN = 4.6;
const BOUNDS = { x0: -4.9, x1: 10, z0: -10, z1: 10 };          // حدود مشي الروبوت جوه المصنع
const OBSTACLES = [                                             // عوايق ثابتة: مركز ونص قياس
  { x: 1.2, z: -6.3, hx: 1.5, hz: .75 },
  { x: -1.5, z: 6.6, hx: 1.5, hz: .75 }
];
const BELT_START = -12.4, BELT_END = -6.7, SLOT_X = -5.2, BELT_TOP = .42;

const reach = () => 1.0 + .72 * state.scale;       // المسافة المناسبة للشيل
const bodyRadius = () => .85 * state.scale;
const forward = () => [sin(state.yaw), cos(state.yaw)];
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const grounded = c => c !== held && c.belt >= 1 && !c.sink;    // على الأرض وثابت
const onPad = c => grounded(c) && c.hold < .05 && distance(c, pads[crates.indexOf(c)]) < .45;
const ready = c => grounded(c) && !onPad(c);

// ---------- تخطيط المسار (A*) ----------
// دالة عامة على أي شبكة: بترجّع المسار والخلايا اللي اتفحصت.
// f = المسافة من البداية (g) + تقدير الباقي (h)، وكل مرة بنكمل من أصغر f.
function aStar(width, height, blocked, start, goal) {
  const id = (x, y) => y * width + x;
  const g = new Float32Array(width * height).fill(Infinity), from = new Int32Array(width * height).fill(-1);
  const closed = new Uint8Array(width * height), open = [], visited = [];
  const h = (x, y) => { // المسافة بحركة في 8 اتجاهات
    const dx = abs(x - goal[0]), dy = abs(y - goal[1]);
    return dx + dy - .5858 * Math.min(dx, dy);
  };
  g[id(...start)] = 0;
  open.push([h(...start), ...start]);
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i][0] < open[best][0]) best = i;
    const [, x, y] = open[best];
    open[best] = open[open.length - 1];
    open.pop();
    if (closed[id(x, y)]) continue;
    closed[id(x, y)] = 1;
    visited.push([x, y]);
    if (x === goal[0] && y === goal[1]) {
      const path = [];
      for (let i = id(x, y); i >= 0; i = from[i]) path.unshift([i % width, Math.floor(i / width)]);
      return { path, visited };
    }
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy;
      if ((!dx && !dy) || nx < 0 || ny < 0 || nx >= width || ny >= height || blocked(nx, ny)) continue;
      if (dx && dy && (blocked(x + dx, y) || blocked(x, y + dy))) continue; // ممنوع يقطع ركن عايق
      const cost = g[id(x, y)] + (dx && dy ? 1.4142 : 1);
      if (cost < g[id(nx, ny)]) {
        g[id(nx, ny)] = cost;
        from[id(nx, ny)] = id(x, y);
        open.push([cost + h(nx, ny), nx, ny]);
      }
    }
  }
  return { path: [], visited };
}

// المسافة من نقطة لأقرب حافة في عايق مستطيل
const boxDistance = (x, z, o) => Math.hypot(Math.max(0, abs(x - o.x) - o.hx), Math.max(0, abs(z - o.z) - o.hz));

// الروبوت كله بيتعامل كنقطة، والعوايق بتكبر بنص قطره
function isFree(x, z, margin = 0) {
  if (x < BOUNDS.x0 || x > BOUNDS.x1 || z < BOUNDS.z0 || z > BOUNDS.z1) return false;
  const r = bodyRadius() + margin;
  return !OBSTACLES.some(o => boxDistance(x, z, o) < r) &&
         !crates.some(c => grounded(c) && Math.hypot(c.x - x, c.z - z) < r + .72);
}
function segmentFree(a, b) {
  const n = Math.ceil(distance(a, b) / .15);
  for (let i = 1; i < n; i++) if (!isFree(lerp(a.x, b.x, i / n), lerp(a.z, b.z, i / n))) return false;
  return true;
}

const CELL = .4, GRID_W = Math.round((BOUNDS.x1 - BOUNDS.x0) / CELL) + 1, GRID_H = Math.round((BOUNDS.z1 - BOUNDS.z0) / CELL) + 1;
const cellAt = p => [clamp(Math.round((p.x - BOUNDS.x0) / CELL), 0, GRID_W - 1), clamp(Math.round((p.z - BOUNDS.z0) / CELL), 0, GRID_H - 1)];
const cellCenter = ([i, j]) => ({ x: BOUNDS.x0 + i * CELL, z: BOUNDS.z0 + j * CELL });

function planPath(from, to) {
  if (segmentFree(from, to)) return [to];
  const open = new Uint8Array(GRID_W * GRID_H);
  for (let j = 0; j < GRID_H; j++) for (let i = 0; i < GRID_W; i++) {
    const c = cellCenter([i, j]);
    open[j * GRID_W + i] = isFree(c.x, c.z, .04) ? 1 : 0;
  }
  // لو البداية أو الهدف لازقين في عايق بناخد أقرب خلية فاضية
  const nearest = cell => {
    let best = cell, bestD = Infinity;
    for (let j = 0; j < GRID_H; j++) for (let i = 0; i < GRID_W; i++) {
      const d = Math.hypot(i - cell[0], j - cell[1]);
      if (open[j * GRID_W + i] && d < bestD) { bestD = d; best = [i, j]; }
    }
    return best;
  };
  const { path } = aStar(GRID_W, GRID_H, (i, j) => !open[j * GRID_W + i], nearest(cellAt(from)), nearest(cellAt(to)));
  const points = [...path.map(cellCenter), to];
  // تنعيم: بنشيل أي نقطة نقدر نعدّي من اللي قبلها للي بعدها على طول
  const out = [];
  let current = from, i = 0;
  while (i < points.length) {
    let far = i;
    for (let k = points.length - 1; k > i; k--) if (segmentFree(current, points[k])) { far = k; break; }
    out.push(points[far]);
    current = points[far];
    i = far + 1;
  }
  return out;
}

// ---------- أوامر ----------
function stopAll() { queue = []; missionOn = false; state.patrol = null; doneText = ''; }

// أمر نص متنفذ (الصندوق بيتشال أو بيتحط) لازم يكمل للآخر الأول
const busy = () => queue.length && (queue[0].type === 'pick' || queue[0].type === 'drop');

function order(list) {
  const current = busy() ? [queue[0]] : [];
  stopAll();
  state.action = 'idle';
  queue = [...current, ...list];
}

// نقطة الوقوف قدام الهدف: أقرب نقطة فاضية للروبوت على دايرة حوالين الهدف
function standPoint(target, from) {
  const r = reach(), direct = Math.atan2(from.x - target.x, from.z - target.z);
  for (let i = 0; i < 24; i++) {
    const a = direct + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * Math.PI / 12;
    const p = { x: target.x + sin(a) * r, z: target.z + cos(a) * r };
    if (isFree(p.x, p.z)) return p;
  }
  return { x: target.x + sin(direct) * r, z: target.z + cos(direct) * r };
}

const pickOrders = c => [
  { type: 'goto', ...standPoint(c, state), crate: c, text: 'رايح للصندوق ' + c.label },
  { type: 'face', target: c }, { type: 'pick', crate: c, t: 0 }
];
const dropOrders = pad => [
  { type: 'goto', ...standPoint(pad, { x: pad.x - 3, z: pad.z * .8 }), text: 'بينقله للمنصة' },
  { type: 'face', target: pad }, { type: 'drop', t: 0, pad }
];

function grabOrDrop(crate) {
  if (busy()) return;
  if (held) return order([{ type: 'drop', t: 0 }]);
  const near = crate || crates.filter(grounded).sort((a, b) => distance(a, state) - distance(b, state))[0];
  if (near && grounded(near)) order(pickOrders(near));
}

function startMission() {
  if (missionOn) { order([]); return; }
  if (!state.endless && !held && crates.every(onPad)) resetCrates();
  order([]);
  missionOn = true;
}

// المهمة بتقرر الخطوة الجاية كل ما الأوامر تخلص
function missionStep() {
  if (held) { queue = dropOrders(pads[crates.indexOf(held)]); return; }
  const left = crates.filter(ready).sort((a, b) => distance(a, state) - distance(b, state));
  if (left.length) { queue = pickOrders(left[0]); return; }
  if (state.endless || crates.some(c => c.belt < 1 || c.sink)) { // لسه فيه صناديق في الطريق
    const home = { x: -1.6, z: 0 };
    if (distance(home, state) > .6) queue = [{ type: 'goto', ...home, text: 'مستني الصناديق الجاية' }];
    else say('مستني الصناديق الجاية');
    return;
  }
  play('dance');
  sound('win');
  doneText = 'المهمة خلصت: كل صندوق على منصته';
}

function play(name) {
  order([]);
  if (name === 'walk' || name === 'run') { state.patrol = name; return; }
  state.action = name;
  state.actionTime = 0;
}

// ---------- خطوة المحاكاة ----------
function simulate(dt) {
  state.time += dt;
  state.scaleNow = approach(state.scaleNow, state.scale, 8, dt);
  state.explodeNow = approach(state.explodeNow, state.explode, 4, dt);

  let dir = null, max = WALK, faceOnly = null, crouch = 0;
  let text = held ? 'شايل الصندوق ' + held.label : CLIPS[state.action].hidden ? 'بيشغّل حركتك' : state.action === 'idle' ? '' : CLIPS[state.action].label;

  // 1) القيادة اليدوية ليها الأولوية، واتجاهها من زاوية الكاميرا
  const inX = (keys.has('KeyD') || keys.has('ArrowRight')) - (keys.has('KeyA') || keys.has('ArrowLeft'));
  const inZ = (keys.has('KeyW') || keys.has('ArrowUp')) - (keys.has('KeyS') || keys.has('ArrowDown'));
  if ((inX || inZ) && !busy()) {
    if (queue.length || missionOn || state.patrol) stopAll();
    state.action = 'idle';
    const s = sin(camera.az), c = cos(camera.az), l = Math.hypot(inX, inZ);
    dir = [(-s * inZ + c * inX) / l, (-c * inZ - s * inX) / l];
    if (keys.has('ShiftLeft') || keys.has('ShiftRight')) max = RUN;
    text = max === RUN ? 'بيجري' : 'بيمشي';
  } else if (queue.length) {
    const q = queue[0];
    if (q.type === 'goto') {
      text = q.text || 'رايح للنقطة اللي اخترتيها';
      ({ dir, max } = followPath(q, dt));
      if (!dir) queue.shift();
    } else if (q.type === 'face') {
      faceOnly = Math.atan2(q.target.x - state.x, q.target.z - state.z);
      if (abs(wrapAngle(faceOnly - state.yaw)) < .03) queue.shift();
      text = statusText;
    } else {
      // الصندوق اتحرك أو الروبوت ماوصلش: نلغي ونخلي المهمة تخطط من جديد
      if (q.type === 'pick' && !q.t && (!grounded(q.crate) || distance(q.crate, state) > reach() + .7)) { queue = []; }
      q.t += dt;
      crouch = q.t < .95 ? 1 : 0;
      if (q.type === 'pick') {
        text = 'بيشيل الصندوق ' + q.crate.label;
        if (q.t > .8 && !held && queue.length) { held = q.crate; sound('grab'); }
      } else {
        text = 'بينزّل الصندوق';
        if (q.t > .8 && held) { releaseCrate(q.pad); sound('drop'); }
      }
      if (q.t > 1.75) queue.shift();
    }
  } else if (missionOn) {
    text = statusText;
    missionStep();
  } else if (state.patrol) {
    // دورية على دايرة نص قطرها 2.6 حوالين المركز
    const r = Math.hypot(state.x, state.z) || .01, ux = state.x / r, uz = state.z / r, pull = clamp((2.6 - r) * .9, -1, 1);
    dir = [uz + ux * pull, -ux + uz * pull];
    const l = Math.hypot(...dir) || 1;
    dir = dir.map(v => v / l);
    max = state.patrol === 'run' ? RUN : WALK;
    text = state.patrol === 'run' ? 'بيجري' : 'بيمشي';
  }

  // 2) اللفّ والسرعة: بيهدّي لو وشه مش ناحية الهدف
  let want = 0;
  if (dir) {
    const diff = wrapAngle(Math.atan2(dir[0], dir[1]) - state.yaw);
    state.yaw += clamp(diff, -4.2 * dt, 4.2 * dt);
    want = max * Math.sqrt(state.scaleNow) * Math.max(0, cos(diff)) ** 2;
  } else if (faceOnly !== null) {
    state.yaw += clamp(wrapAngle(faceOnly - state.yaw), -3 * dt, 3 * dt);
  }
  state.speed = approach(state.speed, want, want ? 6 : 11, dt);
  if (state.speed < .01) state.speed = 0;
  const [fx, fz] = forward();
  state.x += fx * state.speed * dt;
  state.z += fz * state.speed * dt;

  // 3) دورة المشي مربوطة بالمسافة: خطوة كاملة = نص لفة، فالقدم متتزحلقش
  const hip = lerp(25, 40, smooth((state.speed - 2.8) / 1.4));
  const step = 2 * 1.85 * sin(hip * RAD) * state.scaleNow;
  const before = Math.floor(state.phase / Math.PI);
  state.phase += state.speed * dt / step * Math.PI;
  if (Math.floor(state.phase / Math.PI) > before) sound('step');

  // 4) الانحناء والشيل
  state.crouch = clamp(state.crouch + (crouch ? dt / .7 : -dt / .7), 0, 1);
  const arms = held || (busy() && (queue[0].type === 'pick' ? queue[0].t > .1 : queue[0].t < .95));
  state.carry = clamp(state.carry + (arms ? dt / .55 : -dt / .55), 0, 1);

  collide();
  crates.forEach((c, i) => moveCrate(c, i, dt));
  state.beltTime += crates.some(c => c.belt < 1) ? dt : 0;
  say(doneText || text || 'واقف ومستني أوامر');
}

// بيمشي على نقط المسار، ويعيد التخطيط لو حاجة سدّت الطريق
function followPath(q, dt) {
  q.wait = (q.wait || 0) + dt;
  if (!q.path || (q.wait > .7 && !segmentFree(state, q.path[q.i]))) {
    if (q.path && ++q.tries > 12) return {};
    Object.assign(q, { path: planPath(state, q), i: 0, wait: 0, tries: q.tries || 0 });
  }
  const last = q.path.length - 1;
  while (q.i < last && distance(q.path[q.i], state) < .3) q.i++;
  const p = q.path[q.i], d = distance(p, state);
  if (q.i === last && d < .1) return {};
  q.stuck = state.speed < .12 ? (q.stuck || 0) + dt : 0;
  if (q.stuck > 4) return {};
  let left = d;
  for (let k = q.i; k < last; k++) left += distance(q.path[k], q.path[k + 1]);
  // بيهدّي قبل كل لفّة حادة عشان ميخرجش بره المسار
  let max = Math.min(left > 5 && !held ? RUN * .8 : WALK, .35 + left * 2.1);
  if (q.i < last) max = Math.min(max, .9 + d * 1.9);
  return { dir: [(p.x - state.x) / d, (p.z - state.z) / d], max };
}

function releaseCrate(pad) {
  const [fx, fz] = forward(), c = held;
  c.x = pad ? pad.x : clamp(state.x + fx * reach(), BOUNDS.x0 - .3, BOUNDS.x1);
  c.z = pad ? pad.z : clamp(state.z + fz * reach(), BOUNDS.z0, BOUNDS.z1);
  c.yaw = pad ? 0 : state.yaw;
  held = null;
  if (pad) state.delivered++;
}

// رحلة الصندوق: سير ← أرض ← إيد الروبوت ← منصة ← يتشحن تحت الأرض ← سير
const laneZ = lane => (lane - 1) * 2.9;
function moveCrate(c, i, dt) {
  c.hold = clamp(c.hold + (c === held ? dt / .4 : -dt / .4), 0, 1);
  if (c === held) return;

  if (c.sink > 0 || (state.endless && onPad(c))) {
    c.rest += dt;
    if (c.rest > 1.1) c.sink = Math.min(1, c.sink + dt / 1.2);
    if (c.sink === 1) { // اتشحن: نرجّعه على سير فاضي
      const lanes = [0, 1, 2].filter(l => !crates.some(o => o !== c && !(o.sink === 1) && (o.belt < 1 ? o.lane === l : Math.hypot(o.x - SLOT_X, o.z - laneZ(l)) < 1.7)));
      if (lanes.length) Object.assign(c, { lane: lanes[Math.floor(Math.random() * lanes.length)], belt: 0, sink: 0, rest: 0, yaw: 0, x: BELT_START, y: BELT_TOP });
      return;
    }
    c.y = .08 - smooth(c.sink) * 1.4;
    return;
  }
  if (c.belt < 1) {
    c.belt = Math.min(1, c.belt + dt / 3.4);
    c.x = lerp(BELT_START, SLOT_X, c.belt);
    c.z = laneZ(c.lane);
    c.y = BELT_TOP * (1 - smooth((c.x - BELT_END + .3) / (SLOT_X - BELT_END)));
    if (c.belt === 1) sound('drop');
    return;
  }
  c.y = approach(c.y, pads.some(p => distance(p, c) < .7) ? .08 : 0, 12, dt);
}

// تصادم بسيط: الروبوت والصندوق دواير، والعوايق الثابتة مستطيلات
function pushOut(p, r) {
  for (const o of OBSTACLES) {
    const nx = clamp(p.x, o.x - o.hx, o.x + o.hx), nz = clamp(p.z, o.z - o.hz, o.z + o.hz);
    const dx = p.x - nx, dz = p.z - nz, d = Math.hypot(dx, dz);
    if (d >= r) continue;
    if (d < .001) { p.z = o.z + (p.z < o.z ? -1 : 1) * (o.hz + r); continue; }
    p.x = nx + dx / d * r;
    p.z = nz + dz / d * r;
  }
}
function collide() {
  const R = .78;
  pushOut(state, bodyRadius());
  state.x = clamp(state.x, BOUNDS.x0, BOUNDS.x1);
  state.z = clamp(state.z, BOUNDS.z0, BOUNDS.z1);
  for (const c of crates) {
    if (!grounded(c) || c.hold > 0 || busy()) continue;
    const dx = c.x - state.x, dz = c.z - state.z, d = Math.hypot(dx, dz) || .01, over = bodyRadius() + R - .1 - d;
    if (over > 0) { c.x += dx / d * over; c.z += dz / d * over; }
    for (const o of crates) {
      if (o === c || !grounded(o) || o.hold > 0) continue;
      const ox = o.x - c.x, oz = o.z - c.z, od = Math.hypot(ox, oz) || .01, ov = R * 2 - od;
      if (ov > 0) { o.x += ox / od * ov; o.z += oz / od * ov; }
    }
    pushOut(c, R);
    c.x = clamp(c.x, BOUNDS.x0 - .4, BOUNDS.x1 + .6);
    c.z = clamp(c.z, BOUNDS.z0 - .6, BOUNDS.z1 + .6);
  }
}

function say(text) {
  if (text === statusText) return;
  statusText = text;
  $('st-text').textContent = text;
}

// ---------- الصوت: متولّد بالكود (Web Audio) من غير أي ملفات ----------
let audio = null;
function tone(freq, end, length, volume, type = 'sine', delay = 0) {
  const t = audio.currentTime + delay, o = audio.createOscillator(), g = audio.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(end, t + length);
  g.gain.setValueAtTime(volume, t);
  g.gain.exponentialRampToValueAtTime(.0001, t + length);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + length);
}
function sound(name) {
  if (!audio || !state.sound) return;
  if (name === 'step') { tone(120, 45, .11, .22); tone(900, 500, .03, .02, 'square'); }
  if (name === 'grab') { tone(260, 520, .16, .09, 'triangle'); tone(90, 60, .12, .2); }
  if (name === 'drop') { tone(95, 38, .22, .35); tone(420, 210, .1, .05, 'triangle'); }
  if (name === 'win') [523, 659, 784, 1047].forEach((f, i) => tone(f, f, .28, .08, 'triangle', i * .11));
}


/* =====================================================================
   12) الكاميرا والنور
   ===================================================================== */

// az/el زوايا الكاميرا حوالين الروبوت، و goal القيم اللي بتتحرك ناحيتها
const camera = {
  az: .55, el: .2, dist: 12.5, target: [0, 2.5, 0], fov: 38,
  goal: { az: .5, el: .17, dist: 11.5 }, eye: [0, 0, 1], viewProj: m4identity(), inverse: m4identity()
};
const CAMERAS = {
  hero:  { az: .5, el: .17, dist: 12 },
  wide:  { az: .68, el: .5, dist: 30 },
  front: { az: 0, el: .08, dist: 11 },
  side:  { az: Math.PI / 2, el: .08, dist: 11 },
  back:  { az: Math.PI, el: .16, dist: 11.5 },
  topv:  { az: 0, el: 1.35, dist: 20 }
};

function updateCamera(dt) {
  const g = camera.goal, aspect = canvas.width / canvas.height;
  camera.az += wrapAngle(g.az - camera.az) * (1 - Math.exp(-9 * dt));
  camera.el = approach(camera.el, g.el, 9, dt);
  camera.dist = approach(camera.dist, g.dist, 9, dt);
  // في اللقطة الواسعة الكاميرا بتبص على المصنع مش على الروبوت
  const wide = smooth((g.dist - 17) / 9);
  const focus = [state.x * (1 - wide), lerp(1, .6, wide) * 2.55 * state.scaleNow * (1 + state.explodeNow * .5), state.z * (1 - wide)];
  camera.target = camera.target.map((v, i) => approach(v, focus[i], 5, dt));

  // في الشاشات الضيقة ومع التفكيك بنبعد شوية عشان الروبوت ميتقصش
  const d = camera.dist * Math.max(1, .8 / aspect) * (1 + state.explodeNow * .75), [tx, ty, tz] = camera.target;
  camera.eye = [tx + d * sin(camera.az) * cos(camera.el), Math.max(.25, ty + d * sin(camera.el)), tz + d * cos(camera.az) * cos(camera.el)];

  const view = m4lookAt(camera.eye, camera.target, [0, 1, 0]);
  const half = d * Math.tan(camera.fov * RAD / 2);
  const projection = state.ortho
    ? m4orthographic(half * aspect, half, -40, 90)
    : m4perspective(camera.fov * RAD, aspect, .1, 120);
  camera.viewProj = m4multiply(projection, view);
  camera.inverse = m4inverse(camera.viewProj);
}

function sunDirection() {
  const a = state.sunAz * RAD, e = state.sunEl * RAD;
  return [sin(a) * cos(e), sin(e), cos(a) * cos(e)];
}


/* =====================================================================
   13) الرسم
   ---------------------------------------------------------------------
   ترتيب الفريم: خريطة الضل ← المشهد (انعكاس، أرض، مكعبات) ← التوهج ← كاميرا الروبوت
   ===================================================================== */

let palette = {};
function updatePalette() {
  palette = Object.fromEntries(['shell', 'accent', 'dark', 'joint', 'metal', 'glow'].map(k => [k, linear(SKINS[state.skin][k])]));
}
updatePalette();

for (const c of [...crates, ...pads]) c.color = linear(c.hex);
const CRATE_DARK = linear('#22282c');
const PAD_BASE = linear('#16292c');

let current = null; // البرنامج الشغال دلوقتي
function use(p) { current = p; gl.useProgram(p.program); }

const sceneBatch = new CubeBatch(1000); // كل اللي بيتحرك: الروبوت والصناديق والشاشة والمسار
const floorBatch = new CubeBatch(1);
const gizmoBatch = new CubeBatch(8);
const propsBatch = new CubeBatch(160);  // السيور والعوايق (ثابتة)
const wallBatches = [0, 1, 2, 3].map(() => new CubeBatch(220));

const radiusOf = s => Math.min(.075, Math.min(...s) * .3);

// ---------- المصنع ----------
const HALF = 13; // نص عرض المصنع

function buildHall() {
  const env = ENVS[state.env], wall = linear(env.wall), trim = linear(env.trim);
  const accent = linear('#f4540e'), dark = linear('#12201f'), steel = linear('#8d999b'), pale = linear('#d9dfdc'), lamp = linear(env.lamp), yellow = linear('#f2b31b');
  const M = MATERIALS;
  propsBatch.clear();
  wallBatches.forEach(b => b.clear());

  const prop = (x, y, z, s, color, material, emit) => propsBatch.add(m4multiply(m4translation(x, y, z), m4scaling(...s)), s, radiusOf(s), color, material, emit);

  // كل حيطة بتتوصف كأنها في الآخر (z = -13) وبعدين بتلف حوالين مركز المصنع
  const on = (k, x, y, z, s, color, material = M.flat, emit = 0, panel = 0) =>
    wallBatches[k].add(m4chain(m4rotationY(k * Math.PI / 2), m4translation(x, y, z - HALF), m4scaling(...s)), s, radiusOf(s), color, material, emit, 0, panel);

  for (let k = 0; k < 4; k++) {
    for (let i = -2; i <= 2; i++) on(k, i * 5.2, 2.9, -.15, [5.16, 5.8, .3], wall, M.flat, 0, 1);
    on(k, 0, .25, .06, [26.6, .5, .3], trim);
    on(k, 0, 1.62, .02, [26, .16, .1], accent);
    on(k, 0, 5.95, 0, [27, .4, .8], trim);
    on(k, 0, 5.62, .3, [24, .07, .1], lamp, M.flat, 1.3);
    for (let i = -2; i < 2; i++) on(k, (i + .5) * 5.2, 3, .12, [.42, 6, .5], trim);
  }

  // الحيطة 0: الشاشة الكبيرة، ودواليب، ومواسير
  on(0, 0, 3.65, .22, [9.4, 3.1, .3], trim);
  on(0, 0, 3.65, .34, [9, 2.7, .2], linear('#07100f'), M.dark);
  on(0, 0, .55, .9, [6.4, 1.1, 1], trim, M.flat, 0, 1);
  on(0, 0, 1.14, .9, [6.7, .1, 1.2], pale);
  for (let i = 0; i < 5; i++) on(0, -2.5 + i * 1.25, 1.35, .85, [.9, .34, .5], i % 2 ? pale : steel, M.joint);
  for (let i = 0; i < 4; i++) on(0, -10.9 + i * 1.28, 1.35, .6, [1.22, 2.7, 1], i === 2 ? accent : pale, M.shell, 0, 1);
  for (let i = 0; i < 4; i++) on(0, 7.4 + i * .7, 2.9, .35, [.3, 5.4, .3], i === 1 ? accent : steel, M.metal);
  for (const y of [1.2, 3, 4.8]) on(0, 8.45, y, .4, [2.7, .16, .5], trim);

  // الحيطة 1: بوابات السيور، كل بوابة عليها لمبة
  for (let i = -1; i <= 1; i++) {
    const x = i * 2.9;
    on(1, x, 1.15, .2, [2.3, 2.3, .5], trim);
    on(1, x, 1.1, .3, [1.8, 1.9, .4], linear('#050a0a'), M.dark);
    on(1, x, 2.42, .4, [2.3, .24, .5], yellow);
    on(1, x, 2.9, .3, [.5, .22, .3], lamp, M.flat, 1.5);
  }
  for (const x of [-9, 9]) for (let i = 0; i < 7; i++) on(1, x, 2.4 + i * .36, .2, [3, .2, .2], i % 2 ? steel : trim, M.joint);

  // الحيطة 2: باب رول كبير وشبابيك منورة
  for (let i = 0; i < 11; i++) on(2, 0, .6 + i * .42, .16, [7, .38, .22], i % 2 ? pale : steel, M.joint);
  for (const x of [-3.75, 3.75]) on(2, x, 2.6, .25, [.5, 5.2, .6], yellow);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) on(2, s * (6.4 + i * 2.2), 3.8, .1, [1.8, 2, .2], lamp, M.flat, .55);

  // الحيطة 3: رفوف مخزن. ألوان الصناديق من معادلة ثابتة عشان متتغيرش كل مرة
  for (let i = 0; i <= 6; i++) for (const z of [.35, 1.65]) on(3, -9 + i * 3, 2.3, z, [.16, 4.6, .16], accent, M.accent);
  const stock = ['#e0342f', '#ffc629', '#2d5fe0', '#d9dfdc', '#8d999b'].map(linear);
  for (let level = 0; level < 3; level++) {
    on(3, 0, .55 + level * 1.5, 1, [18.2, .14, 1.5], steel, M.joint);
    for (let i = 0; i < 14; i++) {
      const r = abs(sin(i * 12.9898 + level * 78.233) * 43758.5453) % 1;
      if (r < .22) continue;
      const h = .6 + r * .5;
      on(3, -8.35 + i * 1.285, .62 + level * 1.5 + h / 2, 1 + (r - .5) * .2, [.95, h, .95], stock[Math.floor(r * 97) % 5], M.flat, 0, 1);
    }
  }

  // السيور: جسم وحافتين ورجول. الشرايح اللي بتتحرك في addProps
  for (const p of [0, 1, 2]) {
    const z = laneZ(p), length = HALF + BELT_END, x = (BELT_END - HALF) / 2;
    prop(x, .2, z, [length, .28, 1.5], dark, M.dark);
    for (const s of [-1, 1]) {
      prop(x, .32, z + s * .8, [length, .34, .12], accent, M.accent);
      prop(BELT_END + .35, .4, z + s * 1.05, [.2, .8, .2], yellow, M.shell);
      prop(BELT_END + .35, .5, z + s * 1.05, [.22, .14, .22], dark, M.shell);
    }
  }
  // العوايق: منصات خشب عليها معدات، الروبوت لازم يلف حواليها
  for (const o of OBSTACLES) {
    const z = o.z;
    prop(o.x, .08, z, [o.hx * 2, .16, o.hz * 2], linear('#8a5a2b'), M.flat);
    prop(o.x - .75, .62, z, [1.3, .92, 1.3], steel, M.joint);
    prop(o.x - .75, 1.12, z, [1.36, .1, 1.36], accent, M.accent);
    prop(o.x + .7, .46, z, [1.3, .6, 1.2], pale, M.shell);
    prop(o.x + .5, 1, z, [.8, .48, .9], yellow, M.shell);
    prop(o.x - .75, .62, z + .67, [.7, .4, .05], lamp, M.flat, .8);
    prop(o.x - .75, .62, z - .67, [.7, .4, .05], lamp, M.flat, .8);
  }
  propsBatch.upload();
  wallBatches.forEach(b => b.upload());

  floorBatch.clear();
  const s = [HALF * 2 + .6, .5, HALF * 2 + .6];
  floorBatch.add(m4multiply(m4translation(0, -.25, 0), m4scaling(...s)), s, 0, trim, M.flat);
  floorBatch.upload();
}

// بيت عرايس: الحيطة اللي بين الكاميرا والمصنع مش بتترسم
function visibleWalls(eye) {
  return wallBatches.filter((b, k) => [eye[2] > -HALF, eye[0] > -HALF, eye[2] < HALF, eye[0] < HALF][k]);
}

// ---------- وش الروبوت: كل عين شاشة 5×5 ----------
const EYES = {
  normal: ['.###.', '#####', '#####', '#####', '.###.'],
  blink:  ['.....', '.....', '#####', '.....', '.....'],
  happy:  ['.###.', '#####', '##.##', '#...#', '.....'],
  focus:  ['.....', '#####', '#####', '.###.', '.....'],
  wide:   ['#####', '#...#', '#.#.#', '#...#', '#####'],
  love:   ['.#.#.', '#####', '#####', '.###.', '..#..']
};
const MOUTHS = { flat: [[-1, 0], [0, 0], [1, 0]], smile: [[-2, 1], [-1, 0], [0, 0], [1, 0], [2, 1]], open: [[0, 0], [0, 1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
let loveUntil = 0;
function expression() {
  if (state.time < loveUntil) return ['love', 'smile'];
  if (doneText || ['dance', 'wave', 'flex'].includes(state.action)) return ['happy', 'smile'];
  if (state.action === 'jump') return ['wide', 'open'];
  if (state.time % 3.7 > 3.57) return ['blink', 'flat'];
  return [held || busy() ? 'focus' : 'normal', 'flat'];
}
function addFace() {
  const spread = 1 + state.explodeNow, [eyes, mouth] = expression(), s = [.062, .062, .05], m = m4scaling(...s);
  const dot = (x, y) => sceneBatch.add(m4chain(NODE.head.world, m4translation(x, y, .545 * spread), m), s, .012, palette.glow, MATERIALS.glow, 1.7);
  for (const side of [-1, 1]) EYES[eyes].forEach((row, j) => {
    for (let i = 0; i < 5; i++) if (row[i] === '#') dot(side * .25 + (i - 2) * .07, .72 * spread + .05 + (2 - j) * .07);
  });
  for (const [i, j] of MOUTHS[mouth]) dot(i * .07, .72 * spread - .185 + j * .055);
}

// ---------- شاشة المصنع: 38×10 لمبة، كل لمبة مكعب ----------
const FONT = [ // كل رقم 3 أعمدة × 5 صفوف (كل صف رقم ثنائي)
  [7, 5, 5, 5, 7], [2, 6, 2, 2, 7], [7, 1, 7, 4, 7], [7, 1, 7, 1, 7], [5, 5, 7, 1, 1],
  [7, 4, 7, 1, 7], [7, 4, 7, 5, 7], [7, 1, 1, 1, 1], [7, 5, 7, 5, 7], [7, 5, 7, 1, 7]
];
const speedLog = new Array(24).fill(0);
let speedTick = 0;
function addScreen(dt) {
  speedTick += dt;
  if (speedTick > .12) { speedTick = 0; speedLog.push(state.speed); speedLog.shift(); }
  const s = [.17, .17, .06], size = m4scaling(...s), white = linear('#f4fffb'), accent = linear('#ff7a33');
  const led = (i, j, color) => sceneBatch.add(m4multiply(m4translation((i - 18.5) * .226, 3.65 + (4.5 - j) * .226, -HALF + .48), size), s, .02, color, MATERIALS.glow, 1.2);
  // الشمال: عدد الصناديق اللي اتنقلت
  String(state.delivered % 100).padStart(2, '0').split('').forEach((d, n) => FONT[d].forEach((bits, j) => {
    for (let i = 0; i < 3; i++) if (bits & (4 >> i)) led(1 + n * 4 + i, j + 1, white);
  }));
  // تحت الرقم: لمبة لكل صندوق بتنور لما يوصل
  crates.forEach((c, n) => { if (onPad(c) || c.sink || state.time % .8 < .4) for (let i = 0; i < 2; i++) led(1 + n * 3 + i, 8, c.color); });
  // اليمين: منحنى سرعة الروبوت في آخر 3 ثواني
  speedLog.forEach((v, i) => {
    const h = Math.round(clamp(v / RUN, 0, 1) * 8);
    for (let j = 0; j <= h; j++) led(12 + i, 9 - j, j === h ? accent : palette.glow);
  });
}

// ---------- الروبوت والصناديق ----------
function addRobot() {
  const pulse = state.gizmo && state.mode === 0 ? .3 + .12 * sin(state.time * 4) : 0;
  for (const n of NODES) {
    const select = n.pickAs === state.selected ? pulse : 0;
    for (const p of n.parts) {
      const m = MATERIALS[p.mat], panel = p.mat === 'shell' && Math.min(p.s[0], p.s[1]) > .3 ? 1 : 0;
      const beat = p.tag === 'core' ? .75 + .35 * sin(state.time * 2.4) : 1;
      sceneBatch.add(p.world, p.s, radiusOf(p.s), palette[p.mat], m, m.emit * beat, select, panel);
    }
  }
  addFace();
}

// الصندوق: جسم ملون وإطارات غامقة ولوحة بيانات
const CRATE_BOXES = [
  [[0, 0, 0], [CRATE.w, CRATE.h, CRATE.d], 0],
  [[0, 0, 0], [.16, CRATE.h + .05, CRATE.d + .05], 1],
  [[0, .36, 0], [CRATE.w + .05, .1, CRATE.d + .04], 1],
  [[0, -.36, 0], [CRATE.w + .05, .1, CRATE.d + .04], 1],
  [[.36, 0, .51], [.28, .2, .03], 2], [[-.36, 0, -.51], [.28, .2, .03], 2]
];
const LABEL = linear('#eef1ee');
function addProps() {
  for (const c of crates) {
    if (c.sink === 1) continue;
    for (const [t, s, kind] of CRATE_BOXES) {
      sceneBatch.add(m4chain(c.world, m4translation(...t), m4scaling(...s)), s, radiusOf(s), [c.color, CRATE_DARK, LABEL][kind], MATERIALS.shell, 0, 0, kind ? 0 : 1);
    }
  }
  for (const p of pads) {
    const c = crates[pads.indexOf(p)], done = onPad(c) || c.sink > 0;
    const outer = [2, .07, 2], inner = [1.62, .03, 1.62];
    sceneBatch.add(m4multiply(m4translation(p.x, .035, p.z), m4scaling(...outer)), outer, .03, PAD_BASE, MATERIALS.flat);
    sceneBatch.add(m4multiply(m4translation(p.x, .08, p.z), m4scaling(...inner)), inner, .01, p.color, MATERIALS.flat, done ? .55 + .25 * sin(state.time * 6) : 0);
    for (const i of [-1, 1]) for (const j of [-1, 1]) { // لمبات الأركان
      const s = [.14, .12, .14];
      sceneBatch.add(m4multiply(m4translation(p.x + i * .92, .1, p.z + j * .92), m4scaling(...s)), s, .02, p.color, MATERIALS.glow, done ? 2 : .35);
    }
  }
  // شرايح السير بتتحرك طول ما فيه صندوق راكب
  const slat = [.1, .05, 1.36], count = 9, gap = (HALF + BELT_END - .2) / count, shift = (state.beltTime * 2.1) % gap;
  for (let lane = 0; lane < 3; lane++) for (let i = 0; i < count; i++) {
    sceneBatch.add(m4multiply(m4translation(-HALF + .2 + i * gap + shift, .36, laneZ(lane)), m4scaling(...slat)), slat, .01, CRATE_DARK, MATERIALS.joint);
  }
}

// المسار اللي A* اختاره: علامات على الأرض لحد الهدف
function addPath() {
  const q = queue[0];
  if (!q || q.type !== 'goto' || !q.path) return;
  const s = [.1, .02, .26], color = linear('#ff7a33');
  let from = state, offset = .9 - (state.time * 1.2) % .5;
  for (let i = q.i; i < q.path.length; i++) {
    const to = q.path[i], d = distance(from, to), yaw = Math.atan2(to.x - from.x, to.z - from.z);
    for (; offset < d; offset += .5) {
      if (sceneBatch.count > 960) return;
      sceneBatch.add(m4chain(m4translation(lerp(from.x, to.x, offset / d), .02, lerp(from.z, to.z, offset / d)), m4rotationY(yaw), m4scaling(...s)), s, 0, color, MATERIALS.flat, .25);
    }
    offset -= d;
    from = to;
  }
}

// محاور المفصل المختار: مكعبات رفيعة، من غير اختبار عمق عشان تبان دايمًا
const AXES = [['#ff3b3b', 0], ['#4dff7c', 1], ['#3f74ff', 2]].map(([h, i]) => [linear(h), i]);
function drawGizmo() {
  const base = m4multiply(NODE[state.selected].world, m4scaling(1 / state.scaleNow, 1 / state.scaleNow, 1 / state.scaleNow));
  gizmoBatch.clear();
  if (state.gizmo) for (const [color, axis] of AXES) {
    const t = [0, 0, 0], s = [.035, .035, .035], tip = [0, 0, 0];
    t[axis] = .5; s[axis] = 1; tip[axis] = 1.03;
    gizmoBatch.add(m4chain(base, m4translation(...t), m4scaling(...s)), s, 0, color, MATERIALS.flat);
    gizmoBatch.add(m4chain(base, m4translation(...tip), m4scaling(.12, .12, .12)), [.12, .12, .12], 0, color, MATERIALS.flat);
  }
  if (drag.side) { // هدف الحركة العكسية
    const s = [.17, .17, .17];
    gizmoBatch.add(m4chain(m4translation(...drag.target), m4rotationY(state.time * 2), m4scaling(...s)), s, 0, linear('#ffe14d'), MATERIALS.flat);
  }
  if (!gizmoBatch.count) return;
  gizmoBatch.upload();
  use(boxProgram);
  gl.uniformMatrix4fv(current.u.uViewProj, false, camera.viewProj);
  gl.uniform1i(current.u.uMode, 1); // لون صريح من غير إضاءة
  gl.disable(gl.DEPTH_TEST);
  gizmoBatch.draw(false);
  gl.enable(gl.DEPTH_TEST);
}

// ---------- المشهد كله من أي كاميرا ----------
const MIRROR = m4scaling(1, -1, 1);
const LIGHT_VIEW = { half: 18.5, far: 62, back: 32 };
let targetFade = 0, targetX = 0, targetZ = 0;
let quality = 1; // نسبة الدقة: بتقل لوحدها على الأجهزة الضعيفة
let lightViewProj = m4identity();

function drawCubes(viewProj, eye, mode, fade) {
  const env = ENVS[state.env];
  use(boxProgram);
  const u = current.u;
  gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
  gl.uniformMatrix4fv(u.uLightViewProj, false, lightViewProj);
  gl.uniform3fv(u.uEye, eye);
  gl.uniform3fv(u.uSunDir, sunDirection());
  gl.uniform3fv(u.uSunColor, env.sun);
  gl.uniform3fv(u.uSky, env.sky);
  gl.uniform3fv(u.uGround, env.ground);
  gl.uniform3fv(u.uFog, hex(env.fog));
  gl.uniform1f(u.uFade, fade);
  gl.uniform1f(u.uShadowOn, state.shadows && mode === 0 && fade === 1 ? 1 : 0);
  gl.uniform1i(u.uMode, mode);
  const walls = mode === 1 ? [] : visibleWalls(eye); // في عرض الشبكة الحيطان بتزحم الصورة
  for (const b of [sceneBatch, propsBatch, ...walls]) b.draw(mode === 1);
}

function drawFloor(viewProj, mode, opacity) {
  const env = ENVS[state.env];
  use(floorProgram);
  const u = current.u;
  gl.uniformMatrix4fv(u.uViewProj, false, viewProj);
  gl.uniformMatrix4fv(u.uLightViewProj, false, lightViewProj);
  gl.uniform3fv(u.uFloor, hex(env.floor));
  gl.uniform3fv(u.uLine, hex(env.line));
  gl.uniform3fv(u.uFog, hex(env.fog));
  gl.uniform3fv(u.uTrim, hex(env.trim));
  gl.uniform3fv(u.uShade, env.shade);
  gl.uniform3f(u.uTarget, targetX, targetZ, targetFade > .02 ? targetFade : 0);
  gl.uniform3fv(u.uPads, pads.flatMap(p => [p.x, p.z, 1.3]));
  // بقع تعتيم ناعمة تحت كل حاجة لامسة الأرض (Ambient Occlusion تقريبي)
  const feet = ['ankleL', 'ankleR'].map(id => NODE[id].world);
  gl.uniform3fv(u.uBlobs, [
    ...feet.flatMap(m => [m[12], m[14], clamp(.62 - (m[13] - .3) * .4, .01, .62)]),
    ...crates.flatMap(c => [c.world[12], c.world[14], clamp(1.05 - (c.world[13] - .5) * .5, .01, 1.05) * (c.belt < 1 || c.sink ? .01 : 1)])
  ]);
  gl.uniform1f(u.uTime, state.time);
  gl.uniform1f(u.uOpacity, opacity);
  gl.uniform1f(u.uShadowOn, state.shadows && mode === 0 ? 1 : 0);
  gl.uniform1i(u.uMode, mode);
  floorBatch.draw(false);
}

function drawSky(inverse, mode) {
  const env = ENVS[state.env];
  use(skyProgram);
  gl.bindVertexArray(skyVao);
  gl.depthMask(false);
  gl.uniformMatrix4fv(current.u.uInvViewProj, false, inverse);
  gl.uniform3fv(current.u.uTop, hex(env.top));
  gl.uniform3fv(current.u.uFog, hex(env.fog));
  gl.uniform3fv(current.u.uGlow, env.glow);
  gl.uniform3fv(current.u.uSunDir, sunDirection());
  gl.uniform1i(current.u.uMode, mode);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.depthMask(true);
}

function drawWorld(viewProj, inverse, eye, mirror) {
  const mode = state.mode;
  drawSky(inverse, mode);
  if (mirror) {
    // 1) الأرض بتعلّم مكانها في الـ Stencil من غير ما ترسم لون
    gl.enable(gl.STENCIL_TEST);
    gl.stencilFunc(gl.ALWAYS, 1, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.colorMask(false, false, false, false);
    gl.depthMask(false);
    drawFloor(viewProj, mode, 1);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    // 2) المشهد مضروب في S(1, -1, 1)، وبيترسم جوه العلامة بس
    gl.stencilFunc(gl.EQUAL, 1, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
    gl.frontFace(gl.CW); // القلب بيعكس اتجاه المثلثات
    drawCubes(m4multiply(viewProj, MIRROR), eye, mode, .6);
    gl.frontFace(gl.CCW);
    gl.disable(gl.STENCIL_TEST);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  drawFloor(viewProj, mode, mirror ? .8 : 1);
  gl.disable(gl.BLEND);
  drawCubes(viewProj, eye, mode, 1);
}

// ---------- التوهج (Bloom) ----------
// بنرسم الأجزاء المنورة بس في صورة صغيرة، نعمل لها blur أفقي ورأسي، ونجمعها على الشاشة
const bloom = { w: 0, h: 0, targets: [] };
function resizeBloom(w, h) {
  if (bloom.w === w && bloom.h === h) return;
  for (const t of bloom.targets) { gl.deleteTexture(t.texture); gl.deleteFramebuffer(t.framebuffer); if (t.depth) gl.deleteRenderbuffer(t.depth); }
  Object.assign(bloom, { w, h });
  bloom.targets = [0, 1].map(i => {
    const texture = gl.createTexture(), framebuffer = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    let depth = null;
    if (!i) {
      depth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    }
    return { texture, framebuffer, depth };
  });
  gl.bindTexture(gl.TEXTURE_2D, shadowTexture);
}

function fullscreen(program, texture, set) {
  use(program);
  gl.bindVertexArray(skyVao);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(current.u.uImage, 1);
  set(current.u);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.activeTexture(gl.TEXTURE0);
}

function drawBloom(w, h) {
  const bw = Math.max(1, w >> 2), bh = Math.max(1, h >> 2);
  resizeBloom(bw, bh);
  const [a, b] = bloom.targets;
  gl.viewport(0, 0, bw, bh);
  gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  drawCubes(camera.viewProj, camera.eye, 4, 1);
  gl.disable(gl.DEPTH_TEST);
  for (const radius of [1, 2.4]) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.framebuffer);
    fullscreen(blurProgram, a.texture, u => gl.uniform2f(u.uStep, radius / bw, 0));
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer);
    fullscreen(blurProgram, b.texture, u => gl.uniform2f(u.uStep, 0, radius / bh));
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.SRC_ALPHA); // التوهج + (الصورة × تعتيم الأركان)
  fullscreen(composeProgram, a.texture, u => gl.uniform1f(u.uStrength, ENVS[state.env].bloom));
  gl.disable(gl.BLEND);
  gl.enable(gl.DEPTH_TEST);
}

// ---------- كاميرا الروبوت: نفس المشهد من مكان العين في مربع صغير ----------
function drawRobotCamera(w, h) {
  const box = $('pov').getBoundingClientRect(), stage = canvas.getBoundingClientRect();
  if (!box.width || !stage.width) return;
  const k = w / stage.width;
  const x = Math.round((box.left - stage.left) * k), y = Math.round((stage.bottom - box.bottom) * k);
  const pw = Math.round(box.width * k), ph = Math.round(box.height * k), head = NODE.head.world;
  const eye = m4point(head, [0, .72, .72]), view = m4lookAt(eye, m4point(head, [0, .3, 4]), [0, 1, 0]);
  const viewProj = m4multiply(m4perspective(64 * RAD, pw / ph, .1, 80), view);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(x, y, pw, ph);
  gl.viewport(x, y, pw, ph);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  drawWorld(viewProj, m4inverse(viewProj), eye, false);
  gl.disable(gl.SCISSOR_TEST);
}

buildHall();

function render(dt) {
  // سقف مليون ونص بكسل: الشاشات الكبيرة متتقلش على كارت الشاشة
  const budget = Math.sqrt(1.5e6 / Math.max(1, canvas.clientWidth * canvas.clientHeight));
  const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.max(1, budget)) * quality;
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  if (state.spin) camera.goal.az += dt * .22;
  updateCamera(dt);

  const goal = queue[0] && queue[0].type === 'goto' ? queue[0] : null;
  if (goal) { targetX = goal.x; targetZ = goal.z; }
  targetFade = approach(targetFade, goal ? 1 : 0, 10, dt);

  // نجهّز كل المكعبات المتحركة ونبعتها مرة واحدة لكارت الشاشة
  sceneBatch.clear();
  addRobot();
  addProps();
  addScreen(dt);
  addPath();
  sceneBatch.upload();

  // كاميرا الشمس: إسقاط متوازي مغطي المصنع كله
  const L = LIGHT_VIEW, sun = sunDirection();
  lightViewProj = m4multiply(m4orthographic(L.half, L.half, 1, L.far), m4lookAt([sun[0] * L.back, 1 + sun[1] * L.back, sun[2] * L.back], [0, 1, 0], [0, 1, 0]));

  if (state.shadows && state.mode === 0) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFramebuffer);
    gl.viewport(0, 0, SHADOW_SIZE, SHADOW_SIZE);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    use(depthProgram);
    gl.uniformMatrix4fv(current.u.uViewProj, false, lightViewProj);
    sceneBatch.draw(false);
    propsBatch.draw(false);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  gl.viewport(0, 0, w, h);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
  drawWorld(camera.viewProj, camera.inverse, camera.eye, state.reflect && state.mode === 0);
  if (state.bloom && state.mode === 0) drawBloom(w, h);
  drawGizmo();
  if (state.pov) drawRobotCamera(w, h);
  placeTag();
}

// اسم المفصل المختار بيمشي معاه على الشاشة
function placeTag() {
  const tag = $('tag'), n = NODE[state.selected], m = n.world;
  tag.hidden = !state.gizmo;
  if (tag.hidden) return;
  const p = m4point(camera.viewProj, [m[12], m[13], m[14]]);
  const x = (p[0] * .5 + .5) * canvas.clientWidth, y = (.5 - p[1] * .5) * canvas.clientHeight;
  // الاسم بيبعد عن محور الروبوت، فميغطيش على الجسم
  const mid = m4point(camera.viewProj, [state.x, m[13], state.z]);
  const left = p[0] < mid[0] - .01;
  const tx = clamp(left ? x - tag.offsetWidth - 46 : x + 46, 8, Math.max(8, canvas.clientWidth - tag.offsetWidth - 8));
  tag.style.transform = `translate(${tx.toFixed(1)}px, ${clamp(y - 44, 8, canvas.clientHeight - 40).toFixed(1)}px)`;
}


/* =====================================================================
   14) الاختيار بالماوس (Ray picking)
   ===================================================================== */

// نقطة على الشاشة ← شعاع في العالم
function screenRay(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  const x = (clientX - r.left) / r.width * 2 - 1, y = 1 - (clientY - r.top) / r.height * 2;
  const a = m4point(camera.inverse, [x, y, -1]), b = m4point(camera.inverse, [x, y, 1]);
  return { o: a, d: v3normalize(v3sub(b, a)) };
}

// بننقل الشعاع لمساحة المكعب، فيبقى السؤال: بيقطع مكعب من -0.5 لـ 0.5؟
function rayBox(ray, world) {
  const inv = m4inverse(world);
  const o = m4point(inv, ray.o), q = m4point(inv, ray.o.map((v, i) => v + ray.d[i])), d = v3sub(q, o);
  let near = -Infinity, far = Infinity;
  for (let i = 0; i < 3; i++) {
    if (abs(d[i]) < 1e-9) { if (abs(o[i]) > .5) return Infinity; continue; }
    const t1 = (-.5 - o[i]) / d[i], t2 = (.5 - o[i]) / d[i];
    near = Math.max(near, Math.min(t1, t2));
    far = Math.min(far, Math.max(t1, t2));
  }
  return near <= far && far > 0 ? near : Infinity;
}

function pick(clientX, clientY) {
  const ray = screenRay(clientX, clientY);
  let best = { t: Infinity };
  for (const n of NODES) for (const p of n.parts) {
    const t = rayBox(ray, p.world);
    if (t < best.t) best = { t, node: n.pickAs };
  }
  for (const c of crates) {
    const t = rayBox(ray, m4multiply(c.world, m4scaling(CRATE.w, CRATE.h, CRATE.d)));
    if (t < best.t) best = { t, crate: c };
  }
  if (best.t === Infinity && ray.d[1] < -.01) {
    const t = -ray.o[1] / ray.d[1], x = ray.o[0] + ray.d[0] * t, z = ray.o[2] + ray.d[2] * t;
    if (x > BOUNDS.x0 && x < BOUNDS.x1 && z > BOUNDS.z0 && z < BOUNDS.z1) best = { t, floor: { x, z } };
  }
  return best;
}


/* =====================================================================
   15) الواجهة
   ===================================================================== */

function el(tag, props, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (k === 'on') for (const ev in v) e.addEventListener(ev, v[ev]);
    else if (k === 'style' || k.includes('-') || k === 'for' || k === 'class') e.setAttribute(k, v);
    else e[k] = v;
  }
  e.append(...children.filter(c => c != null));
  return e;
}

// سلايدر جاهز: اسم + قيمة + زرار ناقص وزائد
function slider(host, { id, label, min, max, step, unit = '', nudge = step, get, set, done }) {
  const fmt = v => (step < 1 ? (+v).toFixed(2).replace(/0$/, '') : Math.round(v)) + unit;
  const out = el('output', { for: id });
  const input = el('input', { type: 'range', id, min, max, step, on: {
    input: () => { set(+input.value); out.textContent = fmt(get()); },
    change: () => done && done()
  } });
  const bump = d => { set(clamp(+(get() + d).toFixed(3), min, max)); refresh(); if (done) done(); };
  const refresh = () => { input.value = get(); out.textContent = fmt(get()); };
  host.append(el('div', { class: 'slider' },
    el('div', { class: 'cap' }, el('label', { for: id }, label), out),
    el('button', { type: 'button', 'aria-label': label + ': قلّل', on: { click: () => bump(-nudge) } }, '−'),
    input,
    el('button', { type: 'button', 'aria-label': label + ': زوّد', on: { click: () => bump(nudge) } }, '+')));
  refresh();
  return refresh;
}

const refreshers = { joints: [], body: [], shape: [], light: [] };
const runAll = list => list.forEach(f => f());

// ---------- التبويبات ----------
const TABS = ['move', 'joints', 'matrix', 'scene'];
let activeTab = 'move';
function showTab(name, focus) {
  activeTab = name;
  for (const t of TABS) {
    const b = $('tab-' + t), on = t === name;
    b.setAttribute('aria-selected', on);
    b.tabIndex = on ? 0 : -1;
    $('pane-' + t).hidden = !on;
    if (on && focus) b.focus();
  }
}
TABS.forEach((t, i) => {
  $('tab-' + t).addEventListener('click', () => showTab(t));
  $('tab-' + t).addEventListener('keydown', e => {
    const d = { ArrowLeft: 1, ArrowRight: -1 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); showTab(TABS[(i + d + TABS.length) % TABS.length], true); }
  });
});

// ---------- التراجع والإعادة ----------
let past = [], future = [], committed = '{}';
function commit() {
  const now = JSON.stringify(state.manual);
  if (now === committed) return;
  past.push(committed);
  if (past.length > 60) past.shift();
  future = [];
  committed = now;
  syncUndo();
}
function timeTravel(from, to) {
  if (!from.length) return;
  to.push(committed);
  committed = from.pop();
  state.manual = JSON.parse(committed);
  runAll(refreshers.joints);
  syncUndo();
}
function syncUndo() { $('undo').disabled = !past.length; $('redo').disabled = !future.length; }
$('undo').addEventListener('click', () => timeTravel(past, future));
$('redo').addEventListener('click', () => timeTravel(future, past));

function setManual(next) {
  state.manual = { ...next };
  commit();
  runAll(refreshers.joints);
}

// ---------- المفاصل ----------
const JOINT_MAP = ['head', 'waist', 'shoulderR', 'shoulderL', 'elbowR', 'elbowL', 'wristR', 'wristL', 'hipR', 'hipL', 'kneeR', 'kneeL', 'ankleR', 'ankleL'];
const twin = key => key.replace(/([LR])\./, (_, s) => (s === 'L' ? 'R' : 'L') + '.');

function buildJointMap() {
  const host = $('joint-map');
  // شكل جسم مبسط: اليمين على يمين اللوحة والشمال على شمالها
  const rows = [['', 'head', ''], ['shoulderR', 'waist', 'shoulderL'], ['elbowR', '', 'elbowL'], ['wristR', '', 'wristL'], ['hipR', '', 'hipL'], ['kneeR', '', 'kneeL'], ['ankleR', '', 'ankleL']];
  for (const row of rows) for (const id of row) {
    host.append(id ? el('button', { type: 'button', 'data-joint': id, on: { click: () => selectJoint(id) } }, NODE[id].label) : el('span'));
  }
}

function selectJoint(id, openTab) {
  state.selected = id;
  const node = NODE[id];
  $('joint-name').textContent = node.label;
  $('mx-name').textContent = node.label;
  $('tag').textContent = node.label;
  document.querySelectorAll('[data-joint]').forEach(b => b.setAttribute('aria-pressed', b.dataset.joint === id));
  $('mirror').closest('label').hidden = !/[LR]$/.test(id);

  const host = $('dofs');
  host.textContent = '';
  refreshers.joints = [];
  if (!node.dofs.some(d => d.text)) host.append(el('p', {}, 'الحوض هو أصل الشجرة: بيتحرك مع الروبوت كله.'));
  for (const d of node.dofs) {
    if (!d.text) continue;
    refreshers.joints.push(slider(host, {
      id: 'dof-' + d.key.replace('.', '-'), label: d.text, unit: '°', step: 1, nudge: 10,
      // السلايدر بيتجمع على الحركة، فمداه لازم يسمح يلغيها كمان
      min: Math.min(d.min, -10), max: d.max,
      get: () => state.manual[d.key] || 0,
      set: v => {
        state.manual[d.key] = v;
        if ($('mirror').checked && DOF[twin(d.key)]) state.manual[twin(d.key)] = v;
      },
      done: commit
    }));
  }
  const parents = [];
  for (let n = node; n; n = n.parent) parents.unshift(n.id);
  $('mx-chain').textContent = 'World = Root × ' + parents.join(' × ');
  if (openTab && activeTab !== 'matrix') showTab('joints');
}

// ---------- أزرار مجموعات ----------
const syncers = [];
function syncUi() {
  runAll(syncers);
  for (const k in refreshers) runAll(refreshers[k]);
  for (const id of TOGGLES) $(id).checked = state[id];
  $('pov').hidden = !state.pov;
  $('pov-btn').setAttribute('aria-pressed', state.pov);
  $('sound-btn').setAttribute('aria-pressed', state.sound);
}
function choices(host, items, get, set) {
  const buttons = items.map(([label, value, icon]) => el('button', { type: 'button', on: { click: () => { set(value); sync(); } } }, icon, label));
  const sync = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', items[i][1] === get()));
  $(host).append(...buttons);
  sync();
  syncers.push(sync);
  return sync;
}

const currentClip = () => state.patrol || (state.action === 'studio' ? '' : state.action);
const syncClips = choices('clips', Object.entries(CLIPS).filter(([, c]) => !c.hidden).map(([k, c]) => [c.label, k]), currentClip, play);

$('poses').append(...POSES.map(([label, p]) => el('button', { type: 'button', on: { click: () => { play('idle'); setManual(p); } } }, label)));

choices('modes', MODES, () => state.mode, v => { state.mode = v; });

choices('envs', Object.entries(ENVS).map(([k, e]) => [e.label, k]), () => state.env, v => {
  state.env = v;
  state.sunAz = ENVS[v].az;
  state.sunEl = ENVS[v].el;
  buildHall();
  runAll(refreshers.light);
});

choices('skins', Object.entries(SKINS).map(([k, s]) => [s.label, k,
  el('i', {}, ...[s.shell, s.accent, s.dark].map(c => el('b', { style: 'background:' + c })))
]), () => state.skin, v => { state.skin = v; updatePalette(); });

// ---------- سلايدرز المشهد ----------
refreshers.body = [
  slider($('body-sliders'), { id: 'scale', label: 'الحجم (Scaling)', min: .7, max: 1.3, step: .05, nudge: .1, unit: '×', get: () => state.scale, set: v => { state.scale = v; } }),
  slider($('body-sliders'), { id: 'yaw', label: 'اتجاه الروبوت', min: -180, max: 180, step: 1, nudge: 15, unit: '°',
    get: () => Math.round(wrapAngle(state.yaw) / RAD), set: v => { if (!busy()) { order([]); state.yaw = v * RAD; } } })
];
refreshers.shape = [
  slider($('shape-sliders'), { id: 'explode', label: 'تفكيك الأجزاء', min: 0, max: 1.2, step: .05, nudge: .2, get: () => state.explode, set: v => { state.explode = v; } }),
  slider($('shape-sliders'), { id: 'bevel', label: 'نعومة الحواف', min: 0, max: 2, step: .1, nudge: .25, get: () => state.bevel, set: v => { state.bevel = v; buildHall(); } })
];
refreshers.light = [
  slider($('light-sliders'), { id: 'sun-az', label: 'اتجاه الشمس', min: -180, max: 180, step: 1, nudge: 15, unit: '°', get: () => state.sunAz, set: v => { state.sunAz = v; } }),
  slider($('light-sliders'), { id: 'sun-el', label: 'ارتفاع الشمس', min: 10, max: 85, step: 1, nudge: 5, unit: '°', get: () => state.sunEl, set: v => { state.sunEl = v; } }),
  slider($('light-sliders'), { id: 'fov', label: 'زاوية العدسة', min: 18, max: 80, step: 1, nudge: 5, unit: '°', get: () => camera.fov, set: v => { camera.fov = v; } })
];
const TOGGLES = ['ortho', 'shadows', 'reflect', 'bloom', 'spin', 'gizmo', 'endless'];
for (const id of TOGGLES) {
  $(id).checked = state[id];
  $(id).addEventListener('change', e => { state[id] = e.target.checked; });
}

// ---------- شريط الأدوات ----------
$('pov-btn').addEventListener('click', () => { state.pov = !state.pov; syncUi(); });
$('sound-btn').addEventListener('click', () => {
  state.sound = !state.sound;
  if (state.sound) {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    audio.resume();
    sound('grab');
  }
  syncUi();
});
$('panel-btn').addEventListener('click', e => {
  const hidden = $('view-sim').classList.toggle('wide');
  e.currentTarget.setAttribute('aria-pressed', hidden);
});
$('full-btn').addEventListener('click', () => {
  const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  if (done) done.catch(() => say('المتصفح رافض ملء الشاشة هنا'));
});

// ---------- المهمة والصناديق ----------
const crateButtons = crates.map(c => {
  const small = el('small');
  const b = el('button', { type: 'button', on: { click: () => grabOrDrop(c) } },
    el('i', { style: '--c:' + c.hex }), c.label, small);
  $('crate-list').append(el('li', {}, b));
  return () => {
    const text = c === held ? 'في إيده' : c.sink ? 'بيتشحن' : c.belt < 1 ? 'على السير' : onPad(c) ? 'وصل' : 'على الأرض';
    if (small.textContent !== text) small.textContent = text;
  };
});
$('mission').addEventListener('click', startMission);
$('scatter').addEventListener('click', () => {
  if (busy()) return;
  order([]);
  held = null;
  // أماكن عشوائية بعيدة عن بعض وعن المنصات والعوايق والروبوت
  const taken = [...pads, { x: state.x, z: state.z }];
  for (const c of crates) {
    const p = { x: 0, z: 0 };
    for (let i = 0; i < 400; i++) {
      p.x = -3 + Math.random() * 11.5;
      p.z = -8.5 + Math.random() * 17;
      if (taken.every(t => distance(t, p) > 2.7) && OBSTACLES.every(o => boxDistance(p.x, p.z, o) > 2.2)) break;
    }
    taken.push(p);
    Object.assign(c, p, { y: 0, yaw: Math.random() * 3, hold: 0, belt: 1, sink: 0, rest: 0 });
  }
});
$('grab').addEventListener('click', () => grabOrDrop());
$('halt').addEventListener('click', () => play('idle'));

// ---------- الاستوديو ----------
function renderFrames() {
  const host = $('frames');
  host.textContent = '';
  frames.forEach((f, i) => host.append(el('li', {},
    el('button', { type: 'button', on: { click: () => { play('idle'); setManual(f); } } }, 'وضعية ' + (i + 1)),
    el('button', { type: 'button', 'aria-label': 'امسح وضعية ' + (i + 1), on: { click: () => { frames.splice(i, 1); framesChanged(); } } }, '×'))));
  if (!frames.length) host.append(el('li', { class: 'none' }, 'لسه مفيش وضعيات. ظبطي المفاصل واضغطي "سجّل الوضعية".'));
  $('kf-play').disabled = frames.length < 2;
  $('kf-clear').disabled = !frames.length;
}
function framesChanged() {
  if (state.action === 'studio' && frames.length < 2) play('idle');
  saveFrames();
  renderFrames();
}
$('kf-add').addEventListener('click', () => {
  // لو الروبوت واقف بنسجل زوايا السلايدرز، ولو بيتحرك بنسجل اللقطة نفسها
  const source = state.action === 'idle' && !state.speed ? state.manual : pose;
  frames.push(Object.fromEntries(Object.keys(DOF).filter(k => Math.round(source[k] || 0)).map(k => [k, Math.round(source[k])])));
  framesChanged();
});
$('kf-play').addEventListener('click', () => {
  if (state.action === 'studio') return play('idle');
  setManual({});
  play('studio');
});
$('kf-clear').addEventListener('click', () => { frames = []; framesChanged(); });
slider($('kf-speed'), { id: 'kf-time', label: 'الزمن بين الوضعيات', min: .3, max: 2.5, step: .1, nudge: .1, unit: ' ث', get: () => frameTime, set: v => { state.actionTime *= v / frameTime; frameTime = v; } });

// ---------- إعادة الضبط ----------
$('reset').addEventListener('click', () => {
  queue = [];
  play('idle');
  resetCrates();
  Object.assign(state, { x: 0, z: 0, yaw: 0, speed: 0, scale: 1, explode: 0, bevel: 1, carry: 0, crouch: 0, delivered: 0 });
  buildHall();
  setManual({});
  Object.assign(camera.goal, CAMERAS.hero);
  runAll([...refreshers.body, ...refreshers.shape]);
});

// ---------- الكاميرا ----------
const camButtons = [...document.querySelectorAll('[data-cam]')];
function syncCams(name) { camButtons.forEach(b => b.setAttribute('aria-pressed', b.dataset.cam === name)); }
function setCamera(name) {
  Object.assign(camera.goal, CAMERAS[name]);
  if (name !== 'topv') camera.goal.az += state.yaw; // الزوايا بالنسبة لوش الروبوت
  syncCams(name);
}
camButtons.forEach(b => b.addEventListener('click', () => setCamera(b.dataset.cam)));

// ---------- الماوس واللمس ----------
const pointers = new Map();
let dragged = 0, pinch = 0, grabbed = null;
canvas.addEventListener('pointerdown', e => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  if (pointers.size === 1) dragged = 0;
  pinch = 0;
  // لو المسكة على إيد الروبوت، السحب بيحركها بالحركة العكسية
  const hit = pointers.size === 1 && !busy() && !held && !tour.on ? pick(e.clientX, e.clientY) : {};
  grabbed = hit.node && hit.node.startsWith('wrist') ? { side: hit.node.slice(-1), depth: hit.t } : null;
});
canvas.addEventListener('pointermove', e => {
  const last = pointers.get(e.pointerId);
  if (!last) {
    if (e.pointerType === 'mouse') canvas.classList.toggle('hot', pick(e.clientX, e.clientY).t < Infinity);
    return;
  }
  const dx = e.clientX - last[0], dy = e.clientY - last[1];
  pointers.set(e.pointerId, [e.clientX, e.clientY]);
  dragged += Math.hypot(dx, dy);
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) zoom(pinch / d);
    pinch = d;
    return;
  }
  if (dragged < 6) return;
  canvas.classList.add('drag');
  if (grabbed) {
    // الهدف بيتحرك على مستوى موازي للشاشة وعلى نفس بُعد الإيد
    const ray = screenRay(e.clientX, e.clientY), start = screenRay(...grabbed.from || (grabbed.from = last));
    const look = v3normalize(v3sub(camera.target, camera.eye)), t = grabbed.depth * v3dot(start.d, look) / v3dot(ray.d, look);
    if (drag.side !== grabbed.side) selectJoint('elbow' + grabbed.side, true);
    drag.side = grabbed.side;
    drag.target = ray.o.map((v, i) => v + ray.d[i] * t);
    reachTo(drag.side, drag.target);
    runAll(refreshers.joints);
    return;
  }
  camera.goal.az -= dx * .008;
  camera.goal.el = clamp(camera.goal.el + dy * .006, -.08, 1.5);
  syncCams('');
});
const release = e => {
  const single = pointers.size === 1;
  pointers.delete(e.pointerId);
  canvas.classList.remove('drag');
  if (drag.side && !tour.on) { drag.side = null; commit(); }
  if (!single || dragged >= 6 || e.type !== 'pointerup') { if (pointers.size) dragged = 99; return; }
  const hit = pick(e.clientX, e.clientY);
  if (hit.node) {
    if (hit.node === 'head') loveUntil = state.time + 1.6; // بيحب اللي يطبطب عليه
    selectJoint(hit.node, true);
  }
  else if (hit.crate) grabOrDrop(hit.crate);
  else if (hit.floor) order([{ type: 'goto', ...hit.floor }]);
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
function zoom(f) { camera.goal.dist = clamp(camera.goal.dist * f, 4, 42); }
canvas.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(clamp(e.deltaY, -120, 120) * .0012)); }, { passive: false });

// ---------- الكيبورد (بالـ code، فشغال حتى لو الكيبورد عربي) ----------
const DRIVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'];
addEventListener('keydown', e => {
  if (e.altKey) return;
  if (tour.on) { // في العرض: الأسهم بتنقل بين الخطوات
    if (e.code === 'Escape') tourEnd();
    else if (e.code === 'ArrowLeft' || e.code === 'PageDown') { e.preventDefault(); tourMove(1); }
    else if (e.code === 'ArrowRight' || e.code === 'PageUp') { e.preventDefault(); if (tour.step) tourMove(-1); }
    return;
  }
  const t = e.target;
  if (e.ctrlKey || e.metaKey) {
    if (e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? timeTravel(future, past) : timeTravel(past, future); }
    if (e.code === 'KeyY') { e.preventDefault(); timeTravel(future, past); }
    return;
  }
  if (t.type === 'range' && e.code.startsWith('Arrow')) return;
  if (DRIVE.includes(e.code)) { keys.add(e.code); if (e.code.startsWith('Arrow')) e.preventDefault(); return; }
  if (e.repeat) return;
  if (e.code === 'Space' && !t.closest('button, input, a, summary')) { e.preventDefault(); play('jump'); }
  else if (e.code === 'KeyE') grabOrDrop();
  else if (/^Digit[1-6]$/.test(e.code)) setCamera(Object.keys(CAMERAS)[e.code[5] - 1]);
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
document.querySelectorAll('[data-drive]').forEach(b => {
  const off = () => keys.delete(b.dataset.drive);
  b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); keys.add(b.dataset.drive); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture', 'blur', 'keyup']) b.addEventListener(ev, off);
  b.addEventListener('keydown', e => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); keys.add(b.dataset.drive); } });
  b.addEventListener('contextmenu', e => e.preventDefault());
});

// ---------- المصفوفات الحيّة ----------
const MATRIX_VIEWS = [
  ['الإزاحة عن الأب', 'T', n => n.T],
  ['الدوران', 'R', n => n.R],
  ['القياس لأول مكعب', 'S', n => m4scaling(...n.parts[0].s)],
  ['المكان النهائي في العالم', 'World', n => n.world],
  ['على الشاشة', 'P × V × World', n => m4multiply(camera.viewProj, n.world)]
];
const matrixCells = MATRIX_VIEWS.map(([label, symbol]) => {
  const cells = [], body = el('tbody');
  for (let r = 0; r < 4; r++) {
    const tr = el('tr');
    for (let c = 0; c < 4; c++) { const td = el('td'); tr.append(td); cells[c * 4 + r] = td; } // column-major
    body.append(tr);
  }
  $('matrices').append(el('figure', { class: 'mx' }, el('figcaption', {}, label, el('b', { dir: 'ltr' }, symbol)), el('table', {}, body)));
  return cells;
});
function updateMatrixPanel() {
  MATRIX_VIEWS.forEach(([, , get], i) => get(NODE[state.selected]).forEach((v, j) => {
    const text = (abs(v) < .005 ? 0 : v).toFixed(2);
    if (matrixCells[i][j].textContent !== text) matrixCells[i][j].textContent = text;
  }));
}

// ---------- القراءات: 8 مرات في الثانية كفاية للعين ----------
let hudTime = 0, frameCount = 0, slow = 0, slowSum = 0, slowCount = 0, fpsBefore = 0, adapt = true;
// لو السرعة قليلة ثانيتين ورا بعض بننزّل الدقة درجة. ولو ده ماسرّعش حاجة
// يبقى السبب مش كارت الشاشة (شاشة 30 فريم مثلًا)، فبنرجّع الدقة كاملة ونبطّل.
function adaptQuality(fps) {
  if (!adapt || state.time < 3) return;
  if (fps < 8 || fps > 38) { slow = slowSum = slowCount = 0; return; } // تحت 8 = التاب مخفي
  slow += hudTime; slowSum += fps; slowCount++;
  if (slow < 2) return;
  const average = slowSum / slowCount;
  slow = slowSum = slowCount = 0;
  if (fpsBefore && average < fpsBefore * 1.12) { quality = 1; adapt = false; return; }
  fpsBefore = average;
  if (quality > .6) quality -= .2; else adapt = false;
}

function updateHud(dt) {
  hudTime += dt;
  frameCount++;
  if (activeTab === 'matrix') updateMatrixPanel();
  if (hudTime < .125) return;
  const fps = frameCount / hudTime;
  $('tm-fps').textContent = Math.round(fps);
  adaptQuality(fps);
  hudTime = frameCount = 0;
  $('tm-pos').textContent = state.x.toFixed(1) + ' , ' + state.z.toFixed(1);
  $('tm-speed').textContent = state.speed.toFixed(1);
  $('tm-cubes').textContent = sceneBatch.count;
  $('mission').textContent = missionOn ? 'وقّف المهمة' : 'ابدأ المهمة';
  $('grab').textContent = held ? 'نزّل الصندوق' : 'شيل أقرب صندوق';
  $('kf-play').textContent = state.action === 'studio' ? 'وقّف الحركة' : 'شغّل الحركة';
  [...$('frames').children].forEach((li, i) => li.classList.toggle('on', state.action === 'studio' && i === frameIndex));
  runAll(crateButtons);
  syncClips();
  if (document.activeElement !== $('yaw')) refreshers.body[1]();
}


/* =====================================================================
   16) العرض التقديمي
   ---------------------------------------------------------------------
   كل خطوة: عنوان، شرح، زاوية كاميرا، وتجهيز للمشهد. و tick بتشتغل كل فريم.
   ===================================================================== */

const TOUR = [
  { title: 'روبوت كامل من مكعب واحد', text: 'كل جزء قدامكم هو نفس المكعب، بس كل مرة بمصفوفة إزاحة ودوران وقياس مختلفة.',
    cam: { az: .55, el: .2, dist: 14 }, on() { state.explode = .9; } },
  { title: 'المكعب: 6 أوجه و12 مثلث', text: 'ده اللي كارت الشاشة شايفه فعلًا. مفيش موديل جاهز ولا مكتبات، الرؤوس والمصفوفات مكتوبة بالإيد.',
    cam: { az: .75, el: .16, dist: 9 }, on() { state.mode = 1; state.bevel = 0; } },
  { title: 'الهيكل الهرمي', text: 'بنلف الكتف بس، والكوع والإيد بيتحركوا معاه لأن مصفوفة كل مفصل مضروبة في مصفوفة أبوه.',
    cam: { az: .35, el: .14, dist: 10 }, on() { state.gizmo = true; selectJoint('shoulderL'); },
    tick(t) { state.manual['shoulderL.raise'] = 55 - 50 * cos(t * 1.4); state.manual['elbowL.bend'] = 35; } },
  { title: 'الإضاءة محتاجة اتجاه كل وجه', text: 'كل لون هنا هو اتجاه الوجه (normal). الشيدر بيقارنه باتجاه الشمس والعين عشان يحسب اللمعان واللون.',
    cam: { az: .5, el: .18, dist: 9 }, on() { play('dance'); }, tick(t) { state.mode = t % 5 < 2.5 ? 2 : 0; } },
  { title: 'الضل والانعكاس', text: 'الضل: بنرسم المشهد الأول من مكان الشمس ونحفظ العمق. والانعكاس: نفس المشهد مضروب في قياس سالب على محور Y.',
    cam: { az: .6, el: .3, dist: 15 }, on() { state.env = 'sunset'; }, tick(t) { state.sunAz = -150 + t * 16; state.sunEl = 26 + 12 * sin(t * .5); } },
  { title: 'الحركة العكسية (IK)', text: 'بنحدد مكان الإيد بس، والكود بيحسب زوايا الكتف والكوع لوحده بالـ Jacobian. المكعب الأصفر هو الهدف.',
    cam: { az: .45, el: .14, dist: 10 }, on() { state.gizmo = false; },
    tick(t) {
      drag.side = 'L';
      drag.target = m4point(NODE.waist.world, [1.05 + .45 * cos(t * 1.5), .9 + .75 * sin(t * 1.5), 1.15 + .25 * sin(t * .9)]);
      reachTo('L', drag.target);
    } },
  { title: 'تخطيط المسار (A*)', text: 'الروبوت بيقسم الأرض لشبكة ويدور على أقصر طريق حوالين العوايق. العلامات البرتقالي هي المسار اللي اختاره.',
    cam: { az: .5, el: .95, dist: 25 }, on() { Object.assign(state, { x: -.2, z: 8.8 }); this.next = 0; },
    tick() { if (!queue.length) { order([{ type: 'goto', x: -.2, z: this.next++ % 2 ? 8.8 : -8.8, text: 'بيلف حوالين العوايق' }]); } } },
  { title: 'كل ده مع بعض', text: 'الروبوت بيخطط، يمشي، يشيل بالـ IK، ويسلّم، والمصنع بيبعتله صناديق جديدة. الشاشة وراه بتعد اللي اتنقل.',
    cam: { az: .62, el: .42, dist: 24 }, on() { state.endless = true; state.pov = innerWidth > 860; startMission(); } }
];
const TOUR_TIME = 13; // ثواني لكل خطوة في التشغيل التلقائي

const tour = { on: false, step: 0, time: 0, auto: true, saved: null };
const TOUR_KEEP = ['mode', 'bevel', 'explode', 'env', 'sunAz', 'sunEl', 'gizmo', 'pov', 'endless', 'ortho', 'spin'];

function tourReset() {
  queue = [];
  play('idle');
  resetCrates();
  drag.side = null;
  state.manual = {};
  Object.assign(state, { x: 0, z: 0, yaw: 0, speed: 0, carry: 0, crouch: 0, mode: 0, bevel: 1, explode: 0, gizmo: false, pov: false, endless: false, ortho: false, spin: false, env: 'studio', sunAz: ENVS.studio.az, sunEl: ENVS.studio.el });
}
function tourGo(step) {
  const env = state.env, bevel = state.bevel;
  tour.step = clamp(step, 0, TOUR.length - 1);
  tour.time = 0;
  tourReset();
  const s = TOUR[tour.step];
  s.on();
  if (env !== state.env || bevel !== state.bevel) buildHall();
  Object.assign(camera.goal, s.cam);
  $('tour-title').textContent = s.title;
  $('tour-text').textContent = s.text;
  $('tour-count').textContent = (tour.step + 1) + ' من ' + TOUR.length;
  $('tour-prev').disabled = !tour.step;
  $('tour-next').textContent = tour.step === TOUR.length - 1 ? 'إنهاء' : 'التالي';
  syncUi();
}
function tourStart() {
  if (tour.on) return tourEnd();
  tour.saved = Object.fromEntries(TOUR_KEEP.map(k => [k, state[k]]));
  Object.assign(tour, { on: true, auto: true });
  $('view-sim').classList.add('touring');
  $('present').disabled = true;
  $('tour').hidden = false;
  tourGo(0);
  $('tour-auto').setAttribute('aria-pressed', true);
  $('tour-next').focus();
}
function tourEnd() {
  tour.on = false;
  tourReset();
  Object.assign(state, tour.saved);
  buildHall();
  setManual({});
  setCamera('hero');
  $('view-sim').classList.remove('touring');
  $('present').disabled = false;
  $('tour').hidden = true;
  syncUi();
  $('present').focus();
}
function tourMove(d) { if (tour.step + d >= TOUR.length) tourEnd(); else tourGo(tour.step + d); }
function tourTick(dt) {
  if (!tour.on) return;
  tour.time += dt;
  const s = TOUR[tour.step];
  if (s.tick) s.tick(tour.time);
  $('tour-bar').style.width = (tour.auto ? Math.min(1, tour.time / TOUR_TIME) * 100 : 0) + '%';
  if (tour.auto && tour.time > TOUR_TIME && tour.step < TOUR.length - 1) tourMove(1);
}
$('present').addEventListener('click', tourStart);
$('tour-next').addEventListener('click', () => tourMove(1));
$('tour-prev').addEventListener('click', () => tourMove(-1));
$('tour-exit').addEventListener('click', tourEnd);
$('tour-auto').addEventListener('click', e => { tour.auto = !tour.auto; tour.time = 0; e.currentTarget.setAttribute('aria-pressed', tour.auto); });


/* =====================================================================
   17) حلقة التشغيل
   ===================================================================== */

let lastTime = 0;
function frame(now) {
  const real = lastTime ? (now - lastTime) / 1000 : 0;
  const dt = Math.min(real, .05); // لو التاب كان مقفول منقفزش
  lastTime = now;
  tourTick(dt);
  simulate(dt);
  updatePose(dt);
  updateMatrices();
  render(dt);
  updateHud(real);
  requestAnimationFrame(frame);
}

buildJointMap();
syncUi();
selectJoint('shoulderR');
renderFrames();
syncUndo();
syncCams('hero');
showTab('move');

// للتجربة من الكونسول وقت المناقشة
window.robotState = state;

requestAnimationFrame(frame);
