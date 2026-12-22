// Inverse projection of a sheet wrapped around a moving cylinder.
// Sample the reverse side first, then the curved front and the flat sheet.
const fragment = `
precision highp float;
uniform sampler2D paper;
uniform float progress, side, tilt, aspect;
varying vec2 uv;
vec4 samplePage(vec2 p){
 if(side<0.)p.x=1.-p.x;
 return texture2D(paper,p);
}
void main(){
 vec2 p=uv;
 if(side<0.)p.x=1.-p.x;
 float k=sin(progress*3.141593);
 float r=max(.0001,.085*k);
 vec2 axis=normalize(vec2(1.,tilt*k));
 float fold=progress+.10*k;
 float d=dot(vec2(p.x-fold,(p.y-.5)*aspect),axis);
 vec2 normal=axis/vec2(1.,aspect);
 float angle=asin(clamp(-d/r,0.,1.));
 float back=-(3.141593-angle)*r-max(d,0.);
 vec2 q=p+normal*(back-d);
 if(d>=-r && q.x>=0. && q.y>=0. && q.y<=1.){
   float light=.88+.12*sin(angle*3.)-.38*pow(angle/1.571,3.);
   gl_FragColor=vec4(mix(samplePage(q).rgb,vec3(samplePage(q).a),.66)*light,1.);
 }else if(d>=-r){
   vec3 color=samplePage(p+normal*(-angle*r-min(d,0.))).rgb;
   float shadow=exp(-max(0.,-q.x)/r*.6)*k;
   gl_FragColor=vec4(color*(1.-.55*shadow-.24*angle/1.571),1.);
 }else{
   gl_FragColor=vec4(0.,0.,0.,.42*k*exp((d+r)/r));
 }
}`;
export function createCurl(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    premultipliedAlpha: false,
    antialias: false,
  });
  if (!gl) return;
  const program = gl.createProgram()!;
  for (const [type, src] of [
    [
      gl.VERTEX_SHADER,
      "attribute vec2 a; varying vec2 uv; void main(){uv=vec2(a.x,-a.y)*.5+.5; gl_Position=vec4(a,0.,1.);}",
    ],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  );
  const a = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const key of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
    gl.texParameteri(gl.TEXTURE_2D, key, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const [progress, side, tilt, aspect] = [
    "progress",
    "side",
    "tilt",
    "aspect",
  ].map((k) => gl.getUniformLocation(program, k));
  return {
    prepare(sheet: HTMLElement) {
      const buffer = document.createElement("canvas"),
        ctx = buffer.getContext("2d")!;
      const scale = Math.min(
        devicePixelRatio,
        2,
        2048 / Math.max(sheet.clientWidth, sheet.clientHeight),
      );
      canvas.width = buffer.width = sheet.clientWidth * scale;
      canvas.height = buffer.height = sheet.clientHeight * scale;

      for (const img of sheet.querySelectorAll("img")) {
        const ratio = Math.min(
          img.clientWidth / img.naturalWidth,
          img.clientHeight / img.naturalHeight,
        );
        const w = img.naturalWidth * ratio,
          h = img.naturalHeight * ratio;
        ctx.drawImage(
          img,
          (img.offsetLeft + (img.clientWidth - w) / 2) * scale,
          (img.offsetTop + (img.clientHeight - h) / 2) * scale,
          w * scale,
          h * scale,
        );
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        buffer,
      );
      gl.uniform1f(aspect, canvas.height / canvas.width);
    },
    paint(x: number, y: number) {
      gl.uniform1f(progress, Math.abs(x));
      gl.uniform1f(side, Math.sign(x));
      gl.uniform1f(tilt, y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}
