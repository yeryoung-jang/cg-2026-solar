/* 6주차 Task 2 — 5주차 태양계 확장 및 환경 변화 화산 행성.
 * PBR 화산 행성: 태양 거리(용암) + 화산 활동(화산재)의 독립적 변화.
 * 용암 마스크는 기존 3D 노이즈를 사용하되 경계의 보간과 발광만 부드럽게 조정했다.
 * 실행 후 거리·화산 활동 슬라이더와 흑백 마스크를 검증해야 한다.
 */
(() => {
'use strict';

const cv=document.querySelector('#cv'), gl=D.context(cv);
if(!gl)return;

const VS=`#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in vec2 aUV;

uniform mat4 uVP,uModel;

out vec3 vP,vN,vLocal;
out vec2 vUV;

void main(){
  vec4 worldPos=uModel*vec4(aPos,1.0);
  vP=worldPos.xyz;
  vN=mat3(uModel)*aNormal;
  vLocal=aPos;
  vUV=aUV;
  gl_Position=uVP*worldPos;
}`;

const FS=`#version 300 es
precision highp float;

const float PI=3.14159265;

in vec3 vP,vN,vLocal;
in vec2 vUV;
out vec4 outColor;

uniform sampler2D uColor,uNormal,uARM,uEnv;
uniform vec3 uEye,uLight,uTint;

uniform float uRough,uMetal,uNormalStrength;
uniform float uPower,uAmbient,uEnvPower;
uniform float uDistance,uAsh;
uniform float uMaskView;

vec3 srgbToLinear(vec3 c){
  return mix(
    c/12.92,
    pow((c+.055)/1.055,vec3(2.4)),
    step(vec3(.04045),c)
  );
}

vec3 linearToSrgb(vec3 c){
  return mix(
    12.92*c,
    1.055*pow(c,vec3(1./2.4))-.055,
    step(vec3(.0031308),c)
  );
}

// 3차원 위치를 이용한 불규칙한 노이즈
float hash31(vec3 p){
  return fract(
    sin(dot(p,vec3(127.1,311.7,74.7)))
    *43758.5453
  );
}

float noise3(vec3 p){
  vec3 i=floor(p);
  vec3 f=fract(p);

  f=f*f*(3.0-2.0*f);

  float n000=hash31(i+vec3(0.0,0.0,0.0));
  float n100=hash31(i+vec3(1.0,0.0,0.0));
  float n010=hash31(i+vec3(0.0,1.0,0.0));
  float n110=hash31(i+vec3(1.0,1.0,0.0));

  float n001=hash31(i+vec3(0.0,0.0,1.0));
  float n101=hash31(i+vec3(1.0,0.0,1.0));
  float n011=hash31(i+vec3(0.0,1.0,1.0));
  float n111=hash31(i+vec3(1.0,1.0,1.0));

  float a=mix(
    mix(n000,n100,f.x),
    mix(n010,n110,f.x),
    f.y
  );

  float b=mix(
    mix(n001,n101,f.x),
    mix(n011,n111,f.x),
    f.y
  );

  return mix(a,b,f.z);
}

float fbm3(vec3 p){
  float value=0.0;
  float weight=0.5;

  for(int i=0;i<4;i++){
    value+=weight*noise3(p);
    p=p*2.03+vec3(13.7,7.9,4.3);
    weight*=0.5;
  }

  return value/0.9375;
}

// PBR 직접광 계산
vec3 directPBR(
  vec3 N,
  vec3 V,
  vec3 L,
  vec3 base,
  float rough,
  float metal
){
  float nv=max(dot(N,V),0.0);
  float nl=max(dot(N,L),0.0);

  if(nv<=0.0 || nl<=0.0){
    return vec3(0.0);
  }

  vec3 H=normalize(V+L);

  float r=clamp(rough,0.045,1.0);
  float a=r*r;
  float a2=a*a;

  float nh=max(dot(N,H),0.0);
  float d=nh*nh*(a2-1.0)+1.0;

  float D=a2/max(PI*d*d,1e-7);

  vec3 F0=mix(vec3(0.04),base,metal);
  vec3 F=F0+(1.0-F0)
    *pow(1.0-max(dot(H,V),0.0),5.0);

  float k=(r+1.0)*(r+1.0)/8.0;

  float G=
    (nv/(nv*(1.0-k)+k))
    *(nl/(nl*(1.0-k)+k));

  vec3 specular=
    D*F*G/max(4.0*nv*nl,1e-6);

  vec3 kd=(1.0-F)*(1.0-metal);

  return (kd*base/PI+specular)*nl;
}

void main(){
  vec3 N=normalize(vN);
  vec3 V=normalize(uEye-vP);

  // 실제 태양 위치에서 들어오는 빛
  vec3 L=normalize(uLight-vP);

  vec3 base=
    srgbToLinear(texture(uColor,vUV).rgb)*uTint;

  float rough=uRough;
  float metal=uMetal;
  float ao=1.0;

  // ARM Map
  vec3 arm=texture(uARM,vUV).rgb;

  ao=arm.r;
  rough=max(arm.g*uRough,0.045);
  metal=arm.b*uMetal;

  // 첫 번째 조건: 태양과의 거리
  // 0에 가까울수록 뜨거우며 100에서는 용암이 사라진다.
  float heat=
    1.0-clamp(uDistance/100.0,0.0,1.0);

  // 구 표면의 로컬 좌표
  vec3 surface=normalize(vLocal);

  // 기존 3D 노이즈 기반의 용암 분포
  float largePatch=
    noise3(surface*2.8+vec3(1.2,7.4,9.1));

  float midPatch=
    noise3(surface*6.7+vec3(8.4,2.1,3.6));

  float edgeDetail=
    noise3(surface*16.0+vec3(6.3,13.1,4.7));

  float magmaField=
      0.38*largePatch
    + 0.38*midPatch
    + 0.24*edgeDetail;

  // 이전보다 색상 변화의 경계를 부드럽게 보간
  // 밝은 주황색은 중심부에 집중하도록 조정
  float openLava=
    smoothstep(0.50,0.67,magmaField);

  float hotLava=
    smoothstep(0.645,0.765,magmaField);

  float burnedRock=
    smoothstep(0.455,0.61,magmaField);

  // 용암 안에 남아 있는 식은 암석의 질감
  float crustShape=
    noise3(surface*20.0+vec3(5.2,1.4,8.6));

  float cooledCrust=
    smoothstep(0.56,0.75,crustShape);

  // 검은 반점이 지나치게 뚫린 구멍처럼 보이지 않도록 완화
  float lavaGlow=
    heat*openLava*(1.0-0.52*cooledCrust);

  float lavaCore=
    heat*hotLava*(1.0-0.55*cooledCrust);

  float scorched=heat*burnedRock;

  // 첫 번째 위치별 마스크
  float lavaMask=lavaGlow;

  // 암석과 용암 색상의 자연스러운 전환
  // 과한 주황색을 줄이고 어두운 적갈색을 유지
  base=mix(
    base,
    vec3(0.052,0.030,0.024),
    0.50*scorched
  );

  base=mix(
    base,
    vec3(0.32,0.060,0.017),
    0.58*lavaGlow
  );

  base=mix(
    base,
    vec3(0.88,0.24,0.035),
    0.52*lavaCore
  );

  // 용암 영역의 PBR 재질 변경
  rough=mix(rough,0.88,0.26*scorched);
  rough=mix(rough,0.42,0.45*lavaGlow);
  metal=mix(metal,0.0,lavaGlow);

  // 두 번째 조건: 화산 활동
  float ashActivity=
    clamp(uAsh/100.0,0.0,1.0);

  // 화산재가 나타날 표면 위치
  vec3 ashSurface = normalize(vLocal);

  float ashLarge =
    noise3(ashSurface*3.2 + vec3(2.7, 8.1, 1.9));

  float ashDetail =
    fbm3(ashSurface*7.5 + vec3(6.4, 1.8, 9.2));

  float ashField =
      0.72*ashLarge
    + 0.28*ashDetail;

  // 화산 활동이 커질수록 화산재가 덮는 영역이 넓어짐
  float ashMask =
    ashActivity * smoothstep(
      0.68 - 0.22*ashActivity,
      0.86 - 0.18*ashActivity,
      ashField
    );

  // 뜨거운 용암 중심에는 화산재가 덮이지 않도록 한다.
  ashMask*=1.0-lavaCore;

  // 화산재 영역 재질 변경
  base=mix(
    base,
    vec3(0.045,0.043,0.041),
    ashMask
  );

  rough=mix(rough,0.92,ashMask);
  metal=mix(metal,0.0,ashMask);

  // Normal Map 적용
  if(uNormalStrength>0.0){
    vec3 dp1=dFdx(vP);
    vec3 dp2=dFdy(vP);

    vec2 du1=dFdx(vUV);
    vec2 du2=dFdy(vUV);

    vec3 T=
      cross(dp2,N)*du1.x
      +cross(N,dp1)*du2.x;

    vec3 B=
      cross(dp2,N)*du1.y
      +cross(N,dp1)*du2.y;

    float inv=inversesqrt(
      max(max(dot(T,T),dot(B,B)),1e-8)
    );

    vec3 mapN=
      texture(uNormal,vUV).xyz*2.0-1.0;

    mapN.xy*=uNormalStrength;

    N=normalize(
      mat3(T*inv,B*inv,N)*normalize(mapN)
    );
  }

  // 직접광 PBR
  vec3 color=
    directPBR(N,V,L,base,rough,metal)*uPower;

  vec3 F0=mix(vec3(0.04),base,metal);

  // 주변광
  color+=uAmbient*ao*
    (
      base*(1.0-metal)*(1.0-F0)
      +F0
    );

  // Environment Map
  vec3 reflected=reflect(-V,N);

  vec2 envUV=vec2(
    atan(reflected.z,reflected.x)/(2.0*PI)+0.5,
    asin(clamp(reflected.y,-1.0,1.0))/PI+0.5
  );

  vec3 envColor=
    srgbToLinear(
      textureLod(uEnv,envUV,rough*7.0).rgb
    );

  vec3 envF0=mix(vec3(0.04),base,metal);

  color+=uEnvPower*ao*envColor*envF0;

  // 과한 형광 주황빛을 줄이고 뜨거운 중심부만 강조
  vec3 lavaEmission=
      vec3(0.12,0.014,0.002)*lavaGlow
    + vec3(1.18,0.23,0.020)*lavaCore;

  color+=lavaEmission;

  // 용암 마스크 흑백 진단
  if(uMaskView>0.5 && uMaskView<1.5){
    outColor=vec4(vec3(lavaMask),1.0);
    return;
  }

  // 화산재 마스크 흑백 진단
  if(uMaskView>1.5){
    outColor=vec4(vec3(ashMask),1.0);
    return;
  }

  // HDR 값을 화면에 표시할 수 있도록 조정
  color=max(color,vec3(0.0));
  color=color/(1.0+color);

  outColor=vec4(linearToSrgb(color),1.0);
}`;

const sunFS=`#version 300 es
precision highp float;

in vec3 vP,vN;
in vec2 vUV;

uniform vec3 uEye;
out vec4 outColor;

void main(){
  vec3 N=normalize(vN);
  vec3 V=normalize(uEye-vP);

  float facing=
    clamp(dot(N,V),0.0,1.0);

  vec3 center=vec3(1.0,0.88,0.49);
  vec3 edge=vec3(1.0,0.42,0.10);

  vec3 color=mix(
    edge,center,pow(facing,0.55)
  );

  outColor=vec4(
    clamp(color,0.0,1.0),
    1.0
  );
}`;

const blueFS=`#version 300 es
precision highp float;

in vec3 vP,vN,vLocal;
in vec2 vUV;

out vec4 outColor;

uniform vec3 uEye;
uniform vec3 uBlueLightColor;
uniform vec3 uRedLightPos;
uniform vec3 uRedLightColor;
uniform vec3 uSunPos;

void main(){
  vec3 N=normalize(vN);

  // 기존 파란 행성의 기본색
  vec3 base=vec3(0.45,0.65,0.95);

  // 기존 검은 이상 지점
  vec3 surface=normalize(vLocal);
  vec3 center=normalize(vec3(0.46,0.22,0.86));

  float dist=length(surface-center);

  float edgeVariation=
      0.015*sin(surface.x*27.0+surface.y*17.0)
    * sin(surface.y*23.0-surface.z*12.0);

  float halo=
    1.0-smoothstep(
      0.13,0.43,dist+edgeVariation
    );

  float core=
    1.0-smoothstep(
      0.035,0.19,dist+edgeVariation
    );

  // 태양을 향하는 파란 조명
  vec3 V=normalize(uEye-vP);
  vec3 blueDir=normalize(uSunPos-vP);

  float blueDiffuse=
    max(dot(N,blueDir),0.0);

  vec3 blueR=reflect(-blueDir,N);

  float blueSpec=
    pow(max(dot(blueR,V),0.0),10.0)*0.008;

  vec3 blueLight=
    (base*blueDiffuse+vec3(blueSpec))
    *uBlueLightColor;

  // 붉은 경고 비콘의 Point Light
  vec3 toRed=uRedLightPos-vP;

  float redDistance=
    max(length(toRed),0.001);

  vec3 redDir=toRed/redDistance;

  float redDiffuse=
    max(dot(N,redDir),0.0);

  vec3 redR=reflect(-redDir,N);

  float redSpec=
    pow(max(dot(redR,V),0.0),10.0)*0.02;

  float redAtt=
    1.0/(1.0+0.02*redDistance*redDistance);

  vec3 redLight=
    (base*redDiffuse+vec3(redSpec))
    *uRedLightColor*redAtt;

  vec3 color=
    base*0.08+blueLight+redLight;

  color=mix(
    color,
    vec3(0.05,0.06,0.09),
    halo*0.65
  );

  color=mix(
    color,
    vec3(0.008,0.012,0.022),
    core*0.92
  );

  outColor=vec4(color,1.0);
}`;

const beaconFS=`#version 300 es
precision highp float;

in vec3 vP,vN;

uniform vec3 uEye;
uniform float uPulse;

out vec4 outColor;

void main(){
  vec3 N=normalize(vN);
  vec3 V=normalize(uEye-vP);

  float facing=max(dot(N,V),0.0);

  float innerGlow=pow(facing,2.2);
  float rimGlow=pow(1.0-facing,2.0);

  vec3 fakeLightDir=
    normalize(vec3(0.35,0.9,0.6));

  vec3 H=normalize(fakeLightDir+V);

  float hotspot=
    pow(max(dot(N,H),0.0),48.0);

  vec3 base=
    vec3(0.78,0.08,0.06)
    *(0.82+0.58*innerGlow);

  vec3 rim=
    vec3(1.0,0.12,0.10)
    *rimGlow*0.22;

  vec3 hot=
    vec3(1.0,0.72,0.60)
    *hotspot*0.55;

  vec3 color=(base+rim+hot)*uPulse;

  outColor=vec4(
    min(color,vec3(1.0)),
    1.0
  );
}`;

// PBR 화산 행성
const prog=D.program(gl,VS,FS);

const U=D.uniforms(gl,prog,[
  'uVP',
  'uModel',
  'uEye',
  'uLight',
  'uTint',
  'uRough',
  'uMetal',
  'uNormalStrength',
  'uPower',
  'uAmbient',
  'uEnvPower',
  'uColor',
  'uNormal',
  'uARM',
  'uEnv',
  'uDistance',
  'uAsh',
  'uMaskView'
]);

const mesh=D.upload(
  gl,
  D.revolution(D.profiles.sphere(0.95,32),64)
);

const sunMesh=D.upload(
  gl,
  D.revolution(D.profiles.sphere(0.3,24),48)
);

const blueMesh=D.upload(
  gl,
  D.revolution(D.profiles.sphere(0.48,32),64)
);

const blueProg=D.program(gl,VS,blueFS);

const blueU=D.uniforms(gl,blueProg,[
  'uVP',
  'uModel',
  'uEye',
  'uBlueLightColor',
  'uRedLightPos',
  'uRedLightColor',
  'uSunPos'
]);

const beaconMesh=D.upload(
  gl,
  D.revolution(D.profiles.sphere(0.12,24),48)
);

const beaconProg=D.program(gl,VS,beaconFS);

const beaconU=D.uniforms(gl,beaconProg,[
  'uVP',
  'uModel',
  'uEye',
  'uPulse'
]);

const sunProg=D.program(gl,VS,sunFS);

const sunU=D.uniforms(gl,sunProg,[
  'uVP',
  'uModel',
  'uEye'
]);

// 기존 실습에서 제공된 텍스처만 사용
const assets={
  wood_planks:['Diffuse','nor_gl','arm'],
  rusty_metal_04:['Diffuse','nor_gl','arm'],
  rock_boulder_dry:['Diffuse','nor_gl','arm']
};

const textures={};
const jobs=[];
let failed=false;

function load(name){
  const tex=gl.createTexture();

  gl.bindTexture(gl.TEXTURE_2D,tex);

  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([128,128,255,255])
  );

  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR
  );

  jobs.push(new Promise(resolve=>{
    const img=new Image();

    img.onload=()=>{
      gl.bindTexture(gl.TEXTURE_2D,tex);

      gl.pixelStorei(
        gl.UNPACK_FLIP_Y_WEBGL,
        true
      );

      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        img
      );

      gl.generateMipmap(gl.TEXTURE_2D);

      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR
      );

      resolve();
    };

    img.onerror=()=>{
      failed=true;
      resolve();
    };

    img.src=
      'assets/week06/'+name
      +(name.endsWith('_arm')?'.png':'.jpg');
  }));

  return tex;
}

for(const [asset,kinds] of Object.entries(assets)){
  textures[asset]=kinds.map(kind=>{
    return load(asset+'_'+kind);
  });
}

const envTex=load('studio_small_09_tonemapped');

Promise.all(jobs).then(()=>{
  document.querySelector('#status').textContent=
    failed
    ? '텍스처 로딩 실패: HTTP 서버와 파일 경로 확인'
    : '텍스처 로딩 완료 · 화산 행성 재질 적용';
});

// UI 생성
document.querySelector('#ui').innerHTML='';

const S=D.UI('#ui',[
  {
    id:'material',
    type:'select',
    label:'재질 선택',
    value:'rock_boulder_dry',
    options:[
      {value:'rusty_metal_04',label:'녹슨 금속'},
      {value:'wood_planks',label:'나무'},
      {value:'rock_boulder_dry',label:'돌'}
    ]
  },
  {
    id:'rough',
    label:'roughness 배율',
    min:.05,max:1,step:.01,value:1
  },
  {
    id:'metal',
    label:'metallic 배율',
    min:0,max:1,step:.01,value:1
  },
  {
    id:'normal',
    label:'normal 강도',
    min:0,max:10,step:.1,value:5
  },
  {
    id:'power',
    label:'직접광 세기',
    min:0,max:8,step:.1,value:4
  },
  {
    id:'ambient',
    label:'상수 ambient',
    min:0,max:1,step:.01,value:.04
  },
  {
    id:'env',
    label:'환경맵 반사 세기',
    min:0,max:3,step:.1,value:.2
  },
  {
    id:'distance',
    label:'태양과의 거리',
    min:0,max:100,step:1,value:50
  },
  {
    id:'ash',
    label:'화산 활동',
    min:0,max:100,step:1,value:0
  },
  {
    id:'viewMode',
    type:'select',
    label:'화면 표시',
    value:'surface',
    options:[
      {value:'surface',label:'재질 보기'},
      {value:'base',label:'기본 표면 (변화 없음)'},
      {value:'lava',label:'용암 마스크'},
      {value:'ash',label:'화산재 마스크'}
    ]
  }
]);

// 5주차 광원 ON/OFF
let blueLightOn=true;
let redLightOn=true;

window.addEventListener('keydown',(e)=>{
  if(e.repeat)return;

  if(e.key==='1'){
    blueLightOn=!blueLightOn;
  }

  if(e.key==='2'){
    redLightOn=!redLightOn;
  }
});

// 카메라와 모델 행렬
const cam=D.orbit(cv,{
  dist:3.7,
  pitch:.15,
  yaw:0
});

document.querySelector('#reset').onclick=()=>{
  cam.dist=3.7;
  cam.yaw=0;
  cam.pitch=.15;
};

const view=D.M4.create();
const proj=D.M4.create();
const vp=D.M4.create();

const model=D.M4.create();
const sunModel=D.M4.create();
const blueModel=D.M4.create();
const beaconModel=D.M4.create();

let rotationAngle=0;
let lastFrameTime=performance.now();
let isPaused=false;

// 자전 일시정지 기능
const pauseButton=document.createElement('button');
pauseButton.type='button';
pauseButton.textContent='자전 일시정지';

pauseButton.onclick=()=>{
  isPaused=!isPaused;

  pauseButton.textContent=isPaused
    ? '자전 다시 시작'
    : '자전 일시정지';
};

document.querySelector('#ui').appendChild(pauseButton);

document.querySelector('#note').textContent=
  '태양 거리와 화산 활동을 조절하여 표면 변화를 확인하세요. 화면 표시 메뉴에서 기본 표면과 두 마스크를 비교할 수 있습니다.';

let visible=true;

new IntersectionObserver(e=>{
  visible=e[0].isIntersecting;
}).observe(cv);

// 렌더링 루프
D.loop(()=>{
  if(!visible||document.hidden)return;

  D.fit(cv);

  gl.viewport(0,0,cv.width,cv.height);
  gl.clearColor(0.018,0.026,0.055,1.0);
  gl.enable(gl.DEPTH_TEST);

  gl.clear(
    gl.COLOR_BUFFER_BIT
    |gl.DEPTH_BUFFER_BIT
  );

  const eye=cam.eye([0,0,0]);

  D.M4.lookAt(
    view,
    eye,
    [0,0,0],
    [0,1,0]
  );

  D.M4.perspective(
    proj,
    Math.PI/4,
    cv.width/cv.height,
    .1,
    100
  );

  D.M4.multiply(vp,proj,view);

  const now=performance.now();

  const deltaTime=Math.min(
    (now-lastFrameTime)/1000,
    0.05
  );

  lastFrameTime=now;

  if(!isPaused){
    rotationAngle+=deltaTime*0.3;
  }

  // 화산 행성 자전
  D.M4.rotateY(
    model,
    D.M4.identity(model),
    rotationAngle
  );

  // 태양 위치
  const sunDistance=
    1.3+S.distance*0.005;

  // 화산 행성 렌더링
  gl.useProgram(prog);

  gl.uniformMatrix4fv(
    U.uVP,false,vp
  );

  gl.uniformMatrix4fv(
    U.uModel,false,model
  );

  gl.uniform3fv(U.uEye,eye);

  gl.uniform3fv(
    U.uLight,
    [sunDistance,0.5,-0.3]
  );

  gl.uniform3fv(
    U.uTint,
    [.6,.6,.6]
  );

  for(const [key,value] of Object.entries({
    uRough:S.rough,
    uMetal:S.metal,
    uNormalStrength:S.normal,
    uPower:S.power,
    uAmbient:S.ambient,
    uEnvPower:S.env
  })){
    gl.uniform1f(U[key],value);
  }

  gl.uniform1f(
    U.uDistance,
    S.viewMode==='base'?100:S.distance
  );

  gl.uniform1f(
    U.uAsh,
    S.viewMode==='base'?0:S.ash
  );

  gl.uniform1f(
    U.uMaskView,
    S.viewMode==='lava'
      ?1
      :S.viewMode==='ash'
        ?2
        :0
  );

  [...textures[S.material],envTex].forEach(
    (tex,i)=>{
      gl.activeTexture(gl.TEXTURE0+i);
      gl.bindTexture(gl.TEXTURE_2D,tex);

      gl.uniform1i(
        U[['uColor','uNormal','uARM','uEnv'][i]],
        i
      );
    }
  );

  gl.bindVertexArray(mesh.vao);

  gl.drawElements(
    gl.TRIANGLES,
    mesh.count,
    gl.UNSIGNED_SHORT,
    0
  );

  gl.bindVertexArray(null);

  // 태양 렌더링
  D.M4.translate(
    sunModel,
    D.M4.identity(sunModel),
    [sunDistance,0.5,-0.3]
  );

  gl.useProgram(sunProg);

  gl.uniformMatrix4fv(
    sunU.uVP,false,vp
  );

  gl.uniformMatrix4fv(
    sunU.uModel,false,sunModel
  );

  gl.uniform3fv(sunU.uEye,eye);

  gl.bindVertexArray(sunMesh.vao);

  gl.drawElements(
    gl.TRIANGLES,
    sunMesh.count,
    gl.UNSIGNED_SHORT,
    0
  );

  gl.bindVertexArray(null);

  // 붉은 경고 비콘 위치
  const beaconAngle=rotationAngle*3.0;

  const beaconX=
    -1.9+0.7*Math.cos(beaconAngle);

  const beaconZ=
    -0.5-0.7*Math.sin(beaconAngle);

  const warningPulse=
    0.82+0.38*(
      0.5+0.5*Math.sin(performance.now()*0.007)
    );

  // 파란 행성 자전
  D.M4.translate(
    blueModel,
    D.M4.identity(blueModel),
    [-1.9,0.0,-0.5]
  );

  D.M4.rotateY(
    blueModel,
    blueModel,
    rotationAngle*1.67
  );

  // 파란 행성 렌더링
  gl.useProgram(blueProg);

  gl.uniformMatrix4fv(
    blueU.uVP,false,vp
  );

  gl.uniformMatrix4fv(
    blueU.uModel,false,blueModel
  );

  gl.uniform3fv(
    blueU.uSunPos,
    [sunDistance,0.5,-0.3]
  );

  gl.uniform3fv(
    blueU.uEye,
    eye
  );

  gl.uniform3f(
    blueU.uBlueLightColor,
    blueLightOn?0.25:0.0,
    blueLightOn?0.50:0.0,
    blueLightOn?1.00:0.0
  );

  gl.uniform3f(
    blueU.uRedLightPos,
    beaconX,
    0.0,
    beaconZ
  );

  gl.uniform3f(
    blueU.uRedLightColor,
    redLightOn?2.0*warningPulse:0.0,
    redLightOn?0.18*warningPulse:0.0,
    redLightOn?0.14*warningPulse:0.0
  );

  gl.bindVertexArray(blueMesh.vao);

  gl.drawElements(
    gl.TRIANGLES,
    blueMesh.count,
    gl.UNSIGNED_SHORT,
    0
  );

  gl.bindVertexArray(null);

  // 붉은 경고 비콘 렌더링
  D.M4.translate(
    beaconModel,
    D.M4.identity(beaconModel),
    [beaconX,0.0,beaconZ]
  );

  gl.useProgram(beaconProg);

  gl.uniformMatrix4fv(
    beaconU.uVP,false,vp
  );

  gl.uniformMatrix4fv(
    beaconU.uModel,false,beaconModel
  );

  gl.uniform3fv(
    beaconU.uEye,
    eye
  );

  gl.uniform1f(
    beaconU.uPulse,
    redLightOn?warningPulse:0.35
  );

  gl.bindVertexArray(beaconMesh.vao);

  gl.drawElements(
    gl.TRIANGLES,
    beaconMesh.count,
    gl.UNSIGNED_SHORT,
    0
  );

  gl.bindVertexArray(null);
});

})();