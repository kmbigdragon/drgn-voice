// Puts a person, given a mask of where they are, in front of a blurred
// version of the picture or another picture. WebGL 2.

const VERTEX = `#version 300 es
in vec2 corner;
out vec2 at;
void main() {
  at = corner * 0.5 + 0.5;
  gl_Position = vec4(corner, 0.0, 1.0);
}`

// Background only, premultiplied by how much of it is background, so the
// person does not bleed into the blur as a halo.
const EXTRACT = `#version 300 es
precision mediump float;
uniform sampler2D frame;
uniform sampler2D mask;
in vec2 at;
out vec4 color;
void main() {
  float background = 1.0 - smoothstep(0.1, 0.6, texture(mask, at).r);
  color = vec4(texture(frame, at).rgb * background, background);
}`

const BLUR = `#version 300 es
precision mediump float;
uniform sampler2D source;
uniform vec2 stride;
in vec2 at;
out vec4 color;
const float weights[7] = float[7](0.1329, 0.1258, 0.1067, 0.0811, 0.0553, 0.0338, 0.0309);
void main() {
  color = texture(source, at) * weights[0];
  for (int i = 1; i < 7; i++) {
    color += texture(source, at + stride * float(i)) * weights[i];
    color += texture(source, at - stride * float(i)) * weights[i];
  }
}`

const COMPOSE = `#version 300 es
precision mediump float;
uniform sampler2D frame;
uniform sampler2D mask;
uniform sampler2D behind;
uniform vec2 cover;
in vec2 at;
out vec4 color;
void main() {
  float person = smoothstep(0.35, 0.7, texture(mask, at).r);
  vec4 back = texture(behind, (at - 0.5) * cover + 0.5);
  color = vec4(mix(back.rgb / max(back.a, 0.001), texture(frame, at).rgb, person), 1.0);
}`

const BLUR_PASSES = 3

type Target = { texture: WebGLTexture; framebuffer: WebGLFramebuffer }

export class Compositor {
  readonly canvas = new OffscreenCanvas(1, 1)
  private readonly gl: WebGL2RenderingContext
  private readonly extract: WebGLProgram
  private readonly blur: WebGLProgram
  private readonly compose: WebGLProgram
  private readonly frame: WebGLTexture
  private readonly mask: WebGLTexture
  private readonly picture: { texture: WebGLTexture; aspect: number } | null
  private targets: [Target, Target] | null = null
  private small = { width: 1, height: 1 }

  constructor(image: ImageBitmap | null) {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, desynchronized: true })
    if (!gl) throw new Error('WebGL 2 is not available')
    this.gl = gl
    this.extract = this.program(EXTRACT, ['frame', 'mask'])
    this.blur = this.program(BLUR, ['source'])
    this.compose = this.program(COMPOSE, ['frame', 'mask', 'behind'])
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    this.frame = this.texture()
    this.mask = this.texture()
    this.picture = null
    if (image) {
      const texture = this.texture()
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      this.picture = { texture, aspect: image.width / image.height }
    }
  }

  /** The mask holds one byte per pixel, 255 where the person is, top row first. */
  setMask(mask: Uint8Array, width: number, height: number) {
    const { gl } = this
    gl.bindTexture(gl.TEXTURE_2D, this.mask)
    // Data uploads ignore the flip setting, so the rows are turned around here.
    const flipped = new Uint8Array(mask.length)
    for (let y = 0; y < height; y++) flipped.set(mask.subarray(y * width, (y + 1) * width), (height - 1 - y) * width)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, width, height, 0, gl.RED, gl.UNSIGNED_BYTE, flipped)
  }

  /** Draws one camera frame with its background changed into `canvas`. */
  draw(frame: VideoFrame) {
    const { gl, canvas } = this
    const { displayWidth: width, displayHeight: height } = frame
    if (canvas.width !== width || canvas.height !== height) this.resize(width, height)
    gl.bindTexture(gl.TEXTURE_2D, this.frame)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)

    const behind = this.picture?.texture ?? this.blurred()
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    gl.useProgram(this.compose)
    // The picture fills the frame and keeps its shape; what does not fit is cut off.
    const ratio = this.picture ? width / height / this.picture.aspect : 1
    gl.uniform2f(gl.getUniformLocation(this.compose, 'cover'), Math.min(1, ratio), Math.min(1, 1 / ratio))
    this.paint(this.frame, this.mask, behind)
  }

  private blurred(): WebGLTexture {
    const { gl } = this
    const [a, b] = this.targets!
    const { width, height } = this.small
    gl.viewport(0, 0, width, height)
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer)
    gl.useProgram(this.extract)
    this.paint(this.frame, this.mask)
    gl.useProgram(this.blur)
    const stride = gl.getUniformLocation(this.blur, 'stride')
    for (let pass = 0; pass < BLUR_PASSES; pass++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, b.framebuffer)
      gl.uniform2f(stride, (pass + 1) / width, 0)
      this.paint(a.texture)
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.framebuffer)
      gl.uniform2f(stride, 0, (pass + 1) / height)
      this.paint(b.texture)
    }
    return a.texture
  }

  private paint(...textures: WebGLTexture[]) {
    const { gl } = this
    textures.forEach((texture, unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, texture)
    })
    gl.activeTexture(gl.TEXTURE0)
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
  }

  private resize(width: number, height: number) {
    const { gl } = this
    this.canvas.width = width
    this.canvas.height = height
    this.small = { width: Math.max(1, Math.round((width * 270) / height)), height: 270 }
    for (const target of this.targets ?? []) {
      gl.deleteTexture(target.texture)
      gl.deleteFramebuffer(target.framebuffer)
    }
    this.targets = [this.target(), this.target()]
  }

  private target(): Target {
    const { gl } = this
    const texture = this.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, this.small.width, this.small.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const framebuffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    return { texture, framebuffer }
  }

  private texture(): WebGLTexture {
    const { gl } = this
    const texture = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, texture)
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
    for (const filter of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, filter, gl.LINEAR)
    return texture
  }

  private program(fragment: string, samplers: string[]): WebGLProgram {
    const { gl } = this
    const program = gl.createProgram()
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.bindAttribLocation(program, 0, 'corner')
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`shader: ${gl.getProgramInfoLog(program)}`)
    gl.useProgram(program)
    samplers.forEach((name, unit) => gl.uniform1i(gl.getUniformLocation(program, name), unit))
    return program
  }
}
