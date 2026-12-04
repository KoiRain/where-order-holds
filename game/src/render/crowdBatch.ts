const VERTEX = `#version 300 es
layout(location = 0) in vec4 sprite;
uniform vec2 origin;
uniform vec2 inverseViewport;
out vec2 uv;
out vec2 localUv;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 pixel = sprite.xy - origin + (corner - 0.5) * sprite.z;
  gl_Position = vec4(pixel * inverseViewport * vec2(2.0, -2.0) + vec2(-1.0, 1.0), 0.0, 1.0);
  uv = (vec2(mod(sprite.w, 8.0), floor(sprite.w / 8.0)) + corner) / 8.0;
  localUv = corner;
}`

const FRAGMENT = `#version 300 es
precision mediump float;
in vec2 uv;
in vec2 localUv;
uniform sampler2D atlas;
uniform float edge;
out vec4 color;
void main() {
  vec2 inset = clamp(localUv, vec2(edge), vec2(1.0 - edge)) - localUv;
  color = texture(atlas, uv + inset / 8.0);
}`

const MIN_BATCH = 192
const MAX_BATCH = 8192

export interface CrowdSpriteAtlas {
  canvas: HTMLCanvasElement
  bitmap?: ImageBitmap
  stride: number
  worldSide: number
}

function compile(gl: WebGL2RenderingContext, type: number, code: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, code)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  gl.deleteShader(shader)
  return null
}

/** Renders consecutive ordinary bodies in order, leaving effects in their original layers. */
export class CrowdBatch {
  private readonly sprites = new Float32Array(MAX_BATCH * 4)
  private readonly textures = new Map<CrowdSpriteAtlas, WebGLTexture>()
  private atlas: CrowdSpriteAtlas | undefined
  private count = 0
  private left = Infinity
  private top = Infinity
  private right = -Infinity
  private bottom = -Infinity

  static create(): CrowdBatch | null {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      failIfMajorPerformanceCaveat: true,
    })
    if (!gl) return null
    const vertex = compile(gl, gl.VERTEX_SHADER, VERTEX)
    const fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT)
    const program = gl.createProgram()
    const buffer = gl.createBuffer()
    if (!vertex || !fragment || !program || !buffer) return null
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
    gl.useProgram(program)
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(gl.ARRAY_BUFFER, MAX_BATCH * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0)
    gl.vertexAttribDivisor(0, 1)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    return new CrowdBatch(canvas, gl, program)
  }

  private readonly origin: WebGLUniformLocation | null
  private readonly inverseViewport: WebGLUniformLocation | null
  private readonly edge: WebGLUniformLocation | null

  private constructor(private readonly canvas: HTMLCanvasElement, private readonly gl: WebGL2RenderingContext,
    program: WebGLProgram) {
    this.origin = gl.getUniformLocation(program, 'origin')
    this.inverseViewport = gl.getUniformLocation(program, 'inverseViewport')
    this.edge = gl.getUniformLocation(program, 'edge')
  }

  clearTextures(): void {
    for (const texture of this.textures.values()) this.gl.deleteTexture(texture)
    this.textures.clear()
  }

  add(ctx: CanvasRenderingContext2D, atlas: CrowdSpriteAtlas, variant: number, x: number, y: number, side: number): void {
    if (this.atlas !== atlas || this.count === MAX_BATCH) this.flush(ctx)
    this.atlas = atlas
    const index = this.count++ * 4
    this.sprites[index] = x
    this.sprites[index + 1] = y
    this.sprites[index + 2] = side
    this.sprites[index + 3] = variant
    const half = side * 0.5
    this.left = Math.min(this.left, x - half)
    this.top = Math.min(this.top, y - half)
    this.right = Math.max(this.right, x + half)
    this.bottom = Math.max(this.bottom, y + half)
  }

  flush(ctx: CanvasRenderingContext2D): void {
    const atlas = this.atlas
    if (!atlas || !this.count) return
    if (this.count < MIN_BATCH || !this.drawBatch(ctx, atlas)) {
      const { stride } = atlas
      const source = atlas.bitmap ?? atlas.canvas
      for (let index = 0; index < this.count * 4; index += 4) {
        const side = this.sprites[index + 2]
        const variant = this.sprites[index + 3]
        ctx.drawImage(source, (variant % 8) * stride, Math.floor(variant / 8) * stride, stride, stride,
          this.sprites[index] - side * 0.5, this.sprites[index + 1] - side * 0.5, side, side)
      }
    }
    this.count = 0
    this.left = this.top = Infinity
    this.right = this.bottom = -Infinity
  }

  private drawBatch(ctx: CanvasRenderingContext2D, atlas: CrowdSpriteAtlas): boolean {
    const { gl, canvas } = this
    if (gl.isContextLost()) return false
    const { a: scale, e: tx, f: ty } = ctx.getTransform()
    const x = Math.max(0, Math.floor(this.left * scale + tx))
    const y = Math.max(0, Math.floor(this.top * scale + ty))
    const width = Math.min(ctx.canvas.width, Math.ceil(this.right * scale + tx)) - x
    const height = Math.min(ctx.canvas.height, Math.ceil(this.bottom * scale + ty)) - y
    if (width <= 0 || height <= 0) return true
    if (width > canvas.width || height > canvas.height) {
      const capacity = (size: number) => Math.ceil(size / 128) * 128
      canvas.width = Math.max(canvas.width, capacity(width))
      canvas.height = Math.max(canvas.height, capacity(height))
    }
    if (gl.drawingBufferWidth < width || gl.drawingBufferHeight < height) return false
    let texture = this.textures.get(atlas)
    if (!texture) {
      texture = gl.createTexture() ?? undefined
      if (!texture) return false
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas.canvas)
      if (gl.getError() !== gl.NO_ERROR) {
        gl.deleteTexture(texture)
        return false
      }
      this.textures.set(atlas, texture)
    } else gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.viewport(0, gl.drawingBufferHeight - height, width, height)
    gl.clear(gl.COLOR_BUFFER_BIT)
    gl.uniform2f(this.origin, (x - tx) / scale, (y - ty) / scale)
    gl.uniform2f(this.inverseViewport, scale / width, scale / height)
    gl.uniform1f(this.edge, 0.5 / atlas.stride)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.sprites, 0, this.count * 4)
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count)
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.drawImage(canvas, 0, 0, width, height, x, y, width, height)
    ctx.restore()
    return true
  }
}
