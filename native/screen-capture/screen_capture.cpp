// Screen capture for the Windows app, as a Node-API module.
//
// The browser engine's capture cannot hold a steady 60 frames a second on
// displays that are faster than that. This one reads the desktop image with
// DXGI Desktop Duplication at its own even pace, scales it and draws the mouse
// pointer on the GPU, and hands out textures that other processes can open.
// They are in NV12, the format of video encoders (BT.709, limited range):
// the browser engine takes longer than a frame to convert to it. The picture
// never passes through the CPU.
//
// When most of the picture changes at once, as with a cut or a window that
// opens, encoders make one frame that is up to 40 times as large as the others.
// It takes a third of a second to send, in which viewers see a still, and more
// than some connections can take. So a new scene starts out soft, which takes
// few bits, and gets its detail block by block within a fifth of a second.
//
//   start({ x, y, width, height, fps, vendorId, deviceId }, onFrame) -> { width, height } | null
//     Captures the display at the physical point x, y, scaled down to fit,
//     instead of the one before. Null, without touching that one, when the
//     display is not on the given graphics card or cannot be captured.
//     onFrame(ntHandle: Buffer | null, slot: number, timestampUs: number)
//     is called for every frame, and with a null handle when the display is
//     gone, but not after stop().
//   release(slot)   the texture of that frame is no longer used
//   stop()

#define NAPI_VERSION 8
#include <node_api.h>

#include <windows.h>
#include <d3d11_1.h>
#include <d3dcompiler.h>
#include <dxgi1_2.h>
#include <wrl/client.h>

#include <algorithm>
#include <atomic>
#include <cstdint>
#include <cstring>
#include <memory>
#include <string>
#include <thread>
#include <vector>

using Microsoft::WRL::ComPtr;

// Node's functions are looked up in the running program instead of linked, so
// the module needs no import library and loads into any version of Electron.
#define NODE_FUNCTIONS(X)                                                                          \
  X(napi_call_function) X(napi_create_buffer_copy) X(napi_create_double) X(napi_create_function)   \
  X(napi_create_object) X(napi_create_string_utf8) X(napi_create_threadsafe_function)              \
  X(napi_call_threadsafe_function) X(napi_get_cb_info) X(napi_get_named_property) X(napi_get_null) \
  X(napi_get_undefined) X(napi_get_value_double) X(napi_get_value_int64)                           \
  X(napi_release_threadsafe_function) X(napi_set_named_property)
struct Node {
#define X(name) decltype(&::name) name;
  NODE_FUNCTIONS(X)
#undef X
  bool load() {
    HMODULE program = GetModuleHandleW(nullptr);
#define X(name)                                                                              \
  name = reinterpret_cast<decltype(name)>(reinterpret_cast<void*>(GetProcAddress(program, #name))); \
  if (!name) return false;
    NODE_FUNCTIONS(X)
#undef X
    return true;
  }
};
static Node node;

static int64_t now_us() {
  static const int64_t frequency = [] {
    LARGE_INTEGER f;
    QueryPerformanceFrequency(&f);
    return f.QuadPart;
  }();
  LARGE_INTEGER t;
  QueryPerformanceCounter(&t);
  return t.QuadPart / frequency * 1000000 + t.QuadPart % frequency * 1000000 / frequency;
}

static const char kShader[] = R"(
cbuffer Quad : register(b0) {
  float4 target;  // left, top, right, bottom in clip space
  float2 spread;  // distance between samples, in texture coordinates
  float gain;     // share of a new scene that gets its detail with this frame
};
Texture2D image : register(t0);
Texture2D before : register(t1);          // the last picture, at the size of kGlance
Texture2D<float> changes : register(t1);  // drawn by `change`
Texture2D<float2> scene : register(t2);   // drawn by `advance`
SamplerState smooth : register(s0);
struct Vertex { float4 position : SV_Position; float2 at : TEXCOORD; };

Vertex vertex(uint id : SV_VertexID) {
  float2 at = float2(id & 1, id >> 1);
  Vertex v;
  v.position = float4(lerp(target.x, target.z, at.x), lerp(target.y, target.w, at.y), 0, 1);
  v.at = at;
  return v;
}

// Four samples average the pixels that fall together when scaling down.
float4 pixel(Vertex v) : SV_Target {
  return (image.Sample(smooth, v.at + spread * float2(-1, -1)) + image.Sample(smooth, v.at + spread * float2(1, -1)) +
          image.Sample(smooth, v.at + spread * float2(-1, 1)) + image.Sample(smooth, v.at + spread * float2(1, 1))) / 4;
}

static const float3 kLuma = float3(0.2126, 0.7152, 0.0722);
static const uint kGlance = 5, kBlock = 1 << kGlance;  // a mip level, and the pixels that one of its own stands for
static const uint kAll = 6;                            // the mip level of `changes` that is their average

// One where the picture is another than before, zero elsewhere.
float change(Vertex v) : SV_Target {
  return dot(abs(image.SampleLevel(smooth, v.at, kGlance).rgb - before.SampleLevel(smooth, v.at, 0).rgb), kLuma) > 0.05;
}

// x: share of the scene that has its detail. y: share of the picture that usually
// changes from one frame to the next, so that fast motion is not taken for a cut.
float2 advance(Vertex v) : SV_Target {
  float changed = changes.Load(int3(0, 0, kAll));
  float2 last = scene.Load(int3(0, 0, 0));
  bool cut = changed > 0.3 && changed > 2 * last.y;
  return float2(cut ? gain : min(1, last.x + gain), lerp(last.y, changed, 0.1));
}

float3 detailed(float2 at) {
  uint width, height;
  image.GetDimensions(width, height);
  uint2 block = at * float2(width, height) / kBlock;
  // Spreads the blocks that are next evenly over the picture.
  float turn = frac(52.9829189 * frac(dot(block, float2(0.06711056, 0.00583715))));
  return image.SampleLevel(smooth, at, turn < scene.Load(int3(0, 0, 0)).x ? 0 : 2).rgb;
}

float luma(Vertex v) : SV_Target {
  return (16 + 219 * dot(detailed(v.at), kLuma)) / 255;
}

// Half the size in both directions, so each sample is the average of four pixels.
float2 chroma(Vertex v) : SV_Target {
  float3 color = detailed(v.at);
  return (128 + 224 * (color.br - dot(color, kLuma)) / float2(1.8556, 1.5748)) / 255;
}
)";

struct Quad {
  float target[4];
  float spread[2];
  float gain;
  float padding;
};

struct Slot {
  ComPtr<ID3D11Texture2D> texture;
  ComPtr<ID3D11RenderTargetView> luma, chroma;
  HANDLE handle = nullptr;
  std::atomic<bool> busy{false};
};

/** A texture that shaders draw into and read. */
struct Drawable {
  ComPtr<ID3D11Texture2D> texture;
  ComPtr<ID3D11RenderTargetView> target;
  ComPtr<ID3D11ShaderResourceView> view;
};

/** The mouse pointer: a layer painted over the picture, and one that inverts it. */
struct Pointer {
  bool visible = false;
  POINT position{};
  UINT width = 0, height = 0;
  ComPtr<ID3D11ShaderResourceView> paint, invert;
};

class Capture {
 public:
  static constexpr int kSlots = 6;
  static constexpr int64_t kIdleInterval = 250000;
  /** Mip levels, as in the shaders. */
  static constexpr UINT kGlance = 5, kAll = 6;

  int width = 0, height = 0;
  const uint32_t generation;

  Capture(uint32_t generation) : generation(generation) {}

  ~Capture() {
    pause();
    if (events_) node.napi_release_threadsafe_function(events_, napi_tsfn_abort);
    for (Slot& slot : slots_)
      if (slot.handle) CloseHandle(slot.handle);
  }

  /** Prepares everything but the access to the display, see duplicate(). */
  bool open(POINT point, UINT vendor, UINT device, int max_width, int max_height, int fps) {
    fps_ = fps;
    if (!find_output(point, vendor, device)) return false;
    const RECT& r = output_desc_.DesktopCoordinates;
    const double w = r.right - r.left, h = r.bottom - r.top;
    const double scale = std::min({1.0, max_width / w, max_height / h});
    // Video encoders need even sizes.
    width = std::max(2, static_cast<int>(w * scale / 2 + 0.5) * 2);
    height = std::max(2, static_cast<int>(h * scale / 2 + 0.5) * 2);
    return create_pipeline() && create_slots();
  }

  /** Gets access to the display's image. A process can have it once per display: E_INVALIDARG otherwise. */
  HRESULT duplicate() { return output_->DuplicateOutput(device_.Get(), duplication_.ReleaseAndGetAddressOf()); }

  void start(napi_threadsafe_function events) {
    events_ = events;
    resume();
  }

  void resume() {
    stopping_ = false;
    thread_ = std::thread([this] { run(); });
  }

  void pause() {
    stopping_ = true;
    if (thread_.joinable()) thread_.join();
    duplication_.Reset();
  }

  HANDLE handle(int slot) const { return slots_[slot].handle; }
  void release(int slot) { slots_[slot].busy = false; }

 private:
  // ---- setup ----

  bool find_output(POINT point, UINT vendor, UINT device) {
    ComPtr<IDXGIFactory1> factory;
    if (FAILED(CreateDXGIFactory1(IID_PPV_ARGS(&factory)))) return false;
    ComPtr<IDXGIAdapter1> adapter;
    for (UINT a = 0; factory->EnumAdapters1(a, adapter.ReleaseAndGetAddressOf()) == S_OK; a++) {
      ComPtr<IDXGIOutput> output;
      for (UINT o = 0; adapter->EnumOutputs(o, output.ReleaseAndGetAddressOf()) == S_OK; o++) {
        DXGI_OUTPUT_DESC desc;
        if (FAILED(output->GetDesc(&desc)) || !desc.AttachedToDesktop || !PtInRect(&desc.DesktopCoordinates, point)) continue;
        DXGI_ADAPTER_DESC1 card;
        if (FAILED(adapter->GetDesc1(&card)) || card.VendorId != vendor || card.DeviceId != device) return false;
        // The image of a rotated display arrives unrotated. Rare enough to leave to the browser.
        if (desc.Rotation > DXGI_MODE_ROTATION_IDENTITY) return false;
        output_desc_ = desc;
        const D3D_FEATURE_LEVEL level = D3D_FEATURE_LEVEL_11_0;
        return SUCCEEDED(D3D11CreateDevice(adapter.Get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr, D3D11_CREATE_DEVICE_BGRA_SUPPORT, &level, 1,
                                           D3D11_SDK_VERSION, &device_, nullptr, &context_)) &&
               SUCCEEDED(output.As(&output_));
      }
    }
    return false;
  }

  static ComPtr<ID3DBlob> compile(const char* function, const char* target) {
    ComPtr<ID3DBlob> code, errors;
    D3DCompile(kShader, sizeof kShader - 1, nullptr, nullptr, nullptr, function, target, 0, 0, &code, &errors);
    return code;
  }

  bool create_pipeline() {
    const ComPtr<ID3DBlob> vertex = compile("vertex", "vs_5_0");
    if (!vertex || FAILED(device_->CreateVertexShader(vertex->GetBufferPointer(), vertex->GetBufferSize(), nullptr, &vertex_shader_))) return false;
    const struct {
      const char* function;
      ComPtr<ID3D11PixelShader>& shader;
    } shaders[] = {{"pixel", pixel_shader_}, {"change", change_shader_}, {"advance", advance_shader_}, {"luma", luma_shader_}, {"chroma", chroma_shader_}};
    for (const auto& [function, shader] : shaders) {
      const ComPtr<ID3DBlob> code = compile(function, "ps_5_0");
      if (!code || FAILED(device_->CreatePixelShader(code->GetBufferPointer(), code->GetBufferSize(), nullptr, &shader))) return false;
    }

    D3D11_SAMPLER_DESC sampler{};
    sampler.Filter = D3D11_FILTER_MIN_MAG_LINEAR_MIP_POINT;
    sampler.AddressU = sampler.AddressV = sampler.AddressW = D3D11_TEXTURE_ADDRESS_CLAMP;
    sampler.MaxLOD = D3D11_FLOAT32_MAX;
    const CD3D11_BUFFER_DESC constants(sizeof(Quad), D3D11_BIND_CONSTANT_BUFFER);
    const CD3D11_QUERY_DESC done(D3D11_QUERY_EVENT);
    if (FAILED(device_->CreateSamplerState(&sampler, &sampler_)) || FAILED(device_->CreateBuffer(&constants, nullptr, &constants_)) ||
        FAILED(device_->CreateQuery(&done, &done_)))
      return false;

    auto blend = [this](D3D11_BLEND source, D3D11_BLEND target, ID3D11BlendState** state) {
      CD3D11_BLEND_DESC desc{CD3D11_DEFAULT()};
      desc.RenderTarget[0].BlendEnable = TRUE;
      desc.RenderTarget[0].SrcBlend = source;
      desc.RenderTarget[0].DestBlend = target;
      desc.RenderTarget[0].SrcBlendAlpha = D3D11_BLEND_ZERO;
      desc.RenderTarget[0].DestBlendAlpha = D3D11_BLEND_ONE;
      return SUCCEEDED(device_->CreateBlendState(&desc, state));
    };
    return blend(D3D11_BLEND_SRC_ALPHA, D3D11_BLEND_INV_SRC_ALPHA, &paint_blend_) &&
           blend(D3D11_BLEND_INV_DEST_COLOR, D3D11_BLEND_INV_SRC_COLOR, &invert_blend_);
  }

  bool create_slots() {
    D3D11_TEXTURE2D_DESC desc = texture_desc(width, height, D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE);
    D3D11_TEXTURE2D_DESC picture = desc;
    picture.MipLevels = kGlance + 1;
    picture.MiscFlags = D3D11_RESOURCE_MISC_GENERATE_MIPS;
    const D3D11_TEXTURE2D_DESC before = texture_desc(std::max(1, width >> kGlance), std::max(1, height >> kGlance), D3D11_BIND_SHADER_RESOURCE);
    if (!create_drawable(picture, nullptr, picture_) ||
        FAILED(device_->CreateTexture2D(&before, nullptr, &before_)) ||
        FAILED(device_->CreateShaderResourceView(before_.Get(), nullptr, &before_view_)))
      return false;

    const CD3D11_TEXTURE2D_DESC changes(DXGI_FORMAT_R8_UNORM, 1 << kAll, 1 << kAll, 1, kAll + 1, D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE,
                                        D3D11_USAGE_DEFAULT, 0, 1, 0, D3D11_RESOURCE_MISC_GENERATE_MIPS);
    if (!create_drawable(changes, nullptr, changes_)) return false;
    CD3D11_TEXTURE2D_DESC state(DXGI_FORMAT_R32G32_FLOAT, 1, 1, 1, 1, D3D11_BIND_RENDER_TARGET | D3D11_BIND_SHADER_RESOURCE);
    const float fresh[2] = {0, 0};
    const D3D11_SUBRESOURCE_DATA data{fresh, sizeof fresh, 0};
    for (Drawable& scene : scenes_)
      if (!create_drawable(state, &data, scene)) return false;
    state.Usage = D3D11_USAGE_STAGING;
    state.BindFlags = 0;
    state.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
    if (FAILED(device_->CreateTexture2D(&state, nullptr, &scene_copy_))) return false;

    desc.Format = DXGI_FORMAT_NV12;
    desc.MiscFlags = D3D11_RESOURCE_MISC_SHARED | D3D11_RESOURCE_MISC_SHARED_NTHANDLE;
    const CD3D11_RENDER_TARGET_VIEW_DESC luma(D3D11_RTV_DIMENSION_TEXTURE2D, DXGI_FORMAT_R8_UNORM);
    const CD3D11_RENDER_TARGET_VIEW_DESC chroma(D3D11_RTV_DIMENSION_TEXTURE2D, DXGI_FORMAT_R8G8_UNORM);
    for (Slot& slot : slots_) {
      ComPtr<IDXGIResource1> resource;
      if (FAILED(device_->CreateTexture2D(&desc, nullptr, &slot.texture)) ||
          FAILED(device_->CreateRenderTargetView(slot.texture.Get(), &luma, &slot.luma)) ||
          FAILED(device_->CreateRenderTargetView(slot.texture.Get(), &chroma, &slot.chroma)) || FAILED(slot.texture.As(&resource)) ||
          FAILED(resource->CreateSharedHandle(nullptr, DXGI_SHARED_RESOURCE_READ | DXGI_SHARED_RESOURCE_WRITE, nullptr, &slot.handle)))
        return false;
    }
    return true;
  }

  bool create_drawable(const D3D11_TEXTURE2D_DESC& desc, const D3D11_SUBRESOURCE_DATA* data, Drawable& drawable) {
    return SUCCEEDED(device_->CreateTexture2D(&desc, data, &drawable.texture)) &&
           SUCCEEDED(device_->CreateRenderTargetView(drawable.texture.Get(), nullptr, &drawable.target)) &&
           SUCCEEDED(device_->CreateShaderResourceView(drawable.texture.Get(), nullptr, &drawable.view));
  }

  static D3D11_TEXTURE2D_DESC texture_desc(UINT width, UINT height, UINT bind) {
    return CD3D11_TEXTURE2D_DESC(DXGI_FORMAT_B8G8R8A8_UNORM, width, height, 1, 1, bind);
  }

  // ---- the capture thread ----

  /**
   * On a display hardly faster than the target, its own rhythm is the most even
   * one. On a faster display, frames are taken at regular intervals instead.
   */
  bool faster_than_needed() const {
    DEVMODEW mode{};
    mode.dmSize = sizeof mode;
    return EnumDisplaySettingsW(output_desc_.DeviceName, ENUM_CURRENT_SETTINGS, &mode) && mode.dmDisplayFrequency > fps_ * 1.2;
  }

  void run() {
    SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
    const int64_t interval = 1000000 / fps_;
    HANDLE timer = CreateWaitableTimerExW(nullptr, nullptr, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, TIMER_ALL_ACCESS);
    bool paced = faster_than_needed();
    // When the next frame is due.
    int64_t next = now_us(), sent = 0, lost_since = 0;
    bool changed = false;
    while (!stopping_) {
      if (!duplication_) {
        const HRESULT hr = duplicate();
        if (FAILED(hr)) {
          // Denied while the lock screen or a permission prompt is showing,
          // for as long as that takes. Anything else has to clear up soon.
          if (hr == E_ACCESSDENIED) lost_since = 0;
          else if (!lost_since) lost_since = now_us();
          else if (now_us() - lost_since > 10000000) break;
          Sleep(100);
          continue;
        }
        lost_since = 0;
        paced = faster_than_needed();
      }

      // The reported rate is not to be relied on: displays with a dynamic one
      // may run slower or faster at any time. So a regular interval has some
      // patience for a late frame, and the display's rhythm has a limit.
      int64_t patience = 50;
      if (paced) patience = interval / 2000;
      else if (changed || softened_) patience = std::clamp<int64_t>((next - now_us()) / 1000, 1, 50);
      DXGI_OUTDUPL_FRAME_INFO info;
      ComPtr<IDXGIResource> resource;
      const HRESULT hr = duplication_->AcquireNextFrame(static_cast<UINT>(patience), &info, &resource);
      if (SUCCEEDED(hr)) {
        changed |= update(info, resource.Get());
        duplication_->ReleaseFrame();
      } else if (hr != DXGI_ERROR_WAIT_TIMEOUT) {
        if (hr == DXGI_ERROR_DEVICE_REMOVED || hr == DXGI_ERROR_DEVICE_RESET) break;
        // A new display mode, or another desktop such as the lock screen.
        duplication_.Reset();
        continue;
      }
      // An unchanged picture is repeated now and then, for viewers who just came.
      const int64_t now = now_us();
      const bool allowed = paced || now >= next - interval / 4;
      if (desktop_view_ && (((changed || softened_) && allowed) || now - sent > kIdleInterval) && send()) {
        changed = false;
        sent = now;
        if (!paced) next = now - next > interval / 2 ? now + interval : next + interval;
      }

      if (!paced) continue;
      next += interval;
      const int64_t wait = next - now_us();
      if (wait < -interval) next = now_us();
      if (wait <= 0) continue;
      LARGE_INTEGER due;
      due.QuadPart = -wait * 10;
      if (timer && SetWaitableTimer(timer, &due, 0, nullptr, nullptr, FALSE)) WaitForSingleObject(timer, 100);
      else Sleep(static_cast<DWORD>(wait / 1000));
    }
    if (timer) CloseHandle(timer);
    if (!stopping_) node.napi_call_threadsafe_function(events_, new Event{generation, -1, 0}, napi_tsfn_nonblocking);
  }

  /** Takes over what is new: the picture, the pointer's place and its shape. */
  bool update(const DXGI_OUTDUPL_FRAME_INFO& info, IDXGIResource* resource) {
    bool changed = false;
    if (info.LastPresentTime.QuadPart) {
      ComPtr<ID3D11Texture2D> image;
      if (SUCCEEDED(resource->QueryInterface(IID_PPV_ARGS(&image)))) {
        D3D11_TEXTURE2D_DESC desc;
        image->GetDesc(&desc);
        if (!desktop_ || desc.Width != desktop_width_ || desc.Height != desktop_height_) {
          desktop_width_ = desc.Width;
          desktop_height_ = desc.Height;
          const D3D11_TEXTURE2D_DESC own = texture_desc(desc.Width, desc.Height, D3D11_BIND_SHADER_RESOURCE);
          desktop_view_.Reset();
          if (FAILED(device_->CreateTexture2D(&own, nullptr, desktop_.ReleaseAndGetAddressOf())) ||
              FAILED(device_->CreateShaderResourceView(desktop_.Get(), nullptr, &desktop_view_)))
            return false;
        }
        context_->CopyResource(desktop_.Get(), image.Get());
        changed = true;
      }
    }
    if (info.LastMouseUpdateTime.QuadPart) {
      const bool visible = info.PointerPosition.Visible;
      changed |= visible || pointer_.visible;
      pointer_.visible = visible;
      if (visible) pointer_.position = info.PointerPosition.Position;
    }
    if (info.PointerShapeBufferSize) {
      std::vector<uint8_t> shape(info.PointerShapeBufferSize);
      DXGI_OUTDUPL_POINTER_SHAPE_INFO desc;
      UINT size;
      if (SUCCEEDED(duplication_->GetFramePointerShape(static_cast<UINT>(shape.size()), shape.data(), &size, &desc))) {
        set_pointer(desc, shape);
        changed = true;
      }
    }
    return changed;
  }

  void set_pointer(const DXGI_OUTDUPL_POINTER_SHAPE_INFO& desc, const std::vector<uint8_t>& shape) {
    const bool mono = desc.Type == DXGI_OUTDUPL_POINTER_SHAPE_TYPE_MONOCHROME;
    const UINT width = desc.Width, height = mono ? desc.Height / 2 : desc.Height;
    std::vector<uint32_t> paint(width * height), invert(width * height);
    bool inverts = false;
    for (UINT y = 0; y < height; y++) {
      for (UINT x = 0; x < width; x++) {
        const size_t i = y * width + x;
        if (mono) {
          const uint8_t bit = 0x80 >> (x % 8);
          const bool keep = shape[y * desc.Pitch + x / 8] & bit, flip = shape[(y + height) * desc.Pitch + x / 8] & bit;
          if (!keep) paint[i] = flip ? 0xffffffff : 0xff000000;
          else if (flip) invert[i] = 0xffffffff;
        } else {
          uint32_t color;
          memcpy(&color, &shape[y * desc.Pitch + x * 4], 4);
          if (desc.Type == DXGI_OUTDUPL_POINTER_SHAPE_TYPE_COLOR) paint[i] = color;
          else if (color >> 24) invert[i] = color & 0xffffff;
          else paint[i] = color | 0xff000000;
        }
        inverts |= invert[i] != 0;
      }
    }
    pointer_.width = width;
    pointer_.height = height;
    pointer_.paint = pointer_layer(width, height, paint);
    pointer_.invert = inverts ? pointer_layer(width, height, invert) : nullptr;
  }

  ComPtr<ID3D11ShaderResourceView> pointer_layer(UINT width, UINT height, const std::vector<uint32_t>& pixels) {
    const D3D11_TEXTURE2D_DESC desc = texture_desc(width, height, D3D11_BIND_SHADER_RESOURCE);
    const D3D11_SUBRESOURCE_DATA data{pixels.data(), width * 4, 0};
    ComPtr<ID3D11Texture2D> texture;
    ComPtr<ID3D11ShaderResourceView> view;
    if (SUCCEEDED(device_->CreateTexture2D(&desc, &data, &texture))) device_->CreateShaderResourceView(texture.Get(), nullptr, &view);
    return view;
  }

  /** Draws the current picture into a free texture and announces it. False when all are in use. */
  bool send() {
    int free = -1;
    for (int i = 0; i < kSlots && free < 0; i++)
      if (const int slot = (last_slot_ + 1 + i) % kSlots; !slots_[slot].busy) free = slot;
    if (free < 0) return false;
    Slot& slot = slots_[free];

    // The display may have changed its shape since the start: fit it in then.
    const float scale = std::min(static_cast<float>(width) / desktop_width_, static_cast<float>(height) / desktop_height_);
    const float w = desktop_width_ * scale, h = desktop_height_ * scale;
    const float left = std::abs(width - w) < 2 ? 0 : (width - w) / 2, top = std::abs(height - h) < 2 ? 0 : (height - h) / 2;
    const float sx = (width - 2 * left) / desktop_width_, sy = (height - 2 * top) / desktop_height_;

    const float black[4] = {0, 0, 0, 1};
    context_->ClearRenderTargetView(picture_.target.Get(), black);
    set_target(picture_.target.Get(), width, height);
    context_->IASetPrimitiveTopology(D3D11_PRIMITIVE_TOPOLOGY_TRIANGLESTRIP);
    context_->VSSetShader(vertex_shader_.Get(), nullptr, 0);
    context_->PSSetShader(pixel_shader_.Get(), nullptr, 0);
    context_->VSSetConstantBuffers(0, 1, constants_.GetAddressOf());
    context_->PSSetConstantBuffers(0, 1, constants_.GetAddressOf());
    context_->PSSetSamplers(0, 1, sampler_.GetAddressOf());

    draw(desktop_view_.Get(), nullptr, left, top, width - 2 * left, height - 2 * top, desktop_width_, desktop_height_);
    if (pointer_.visible) {
      const float x = left + pointer_.position.x * sx, y = top + pointer_.position.y * sy;
      const float pw = pointer_.width * sx, ph = pointer_.height * sy;
      if (pointer_.paint) draw(pointer_.paint.Get(), paint_blend_.Get(), x, y, pw, ph, pointer_.width, pointer_.height);
      if (pointer_.invert) draw(pointer_.invert.Get(), invert_blend_.Get(), x, y, pw, ph, pointer_.width, pointer_.height);
    }

    set_target(changes_.target.Get(), 1 << kAll, 1 << kAll);
    context_->GenerateMips(picture_.view.Get());
    context_->PSSetShaderResources(1, 1, before_view_.GetAddressOf());
    context_->PSSetShader(change_shader_.Get(), nullptr, 0);
    draw(picture_.view.Get(), nullptr, 0, 0, static_cast<float>(width), static_cast<float>(height), width, height);

    std::swap(scenes_[0], scenes_[1]);
    set_target(scenes_[0].target.Get(), 1, 1);
    context_->GenerateMips(changes_.view.Get());
    ID3D11ShaderResourceView* known[] = {changes_.view.Get(), scenes_[1].view.Get()};
    context_->PSSetShaderResources(1, 2, known);
    context_->PSSetShader(advance_shader_.Get(), nullptr, 0);
    draw(picture_.view.Get(), nullptr, 0, 0, static_cast<float>(width), static_cast<float>(height), width, height);

    set_target(slot.luma.Get(), width, height);
    context_->PSSetShaderResources(2, 1, scenes_[0].view.GetAddressOf());
    context_->PSSetShader(luma_shader_.Get(), nullptr, 0);
    draw(picture_.view.Get(), nullptr, 0, 0, static_cast<float>(width), static_cast<float>(height), width, height);
    set_target(slot.chroma.Get(), width / 2, height / 2);
    context_->PSSetShader(chroma_shader_.Get(), nullptr, 0);
    draw(picture_.view.Get(), nullptr, 0, 0, static_cast<float>(width), static_cast<float>(height), width, height);
    ID3D11ShaderResourceView* none[3] = {};
    context_->PSSetShaderResources(0, 3, none);
    context_->CopySubresourceRegion(before_.Get(), 0, 0, 0, 0, picture_.texture.Get(), kGlance, nullptr);
    context_->CopyResource(scene_copy_.Get(), scenes_[0].texture.Get());

    // The texture carries no lock, so it is handed over only once it is finished.
    context_->End(done_.Get());
    context_->Flush();
    for (const int64_t start = now_us(); context_->GetData(done_.Get(), nullptr, 0, 0) == S_FALSE && now_us() - start < 50000;) Sleep(0);
    D3D11_MAPPED_SUBRESOURCE scene;
    softened_ = true;
    if (SUCCEEDED(context_->Map(scene_copy_.Get(), 0, D3D11_MAP_READ, D3D11_MAP_FLAG_DO_NOT_WAIT, &scene))) {
      softened_ = *static_cast<const float*>(scene.pData) < 1;
      context_->Unmap(scene_copy_.Get(), 0);
    }

    slot.busy = true;
    last_slot_ = free;
    auto* event = new Event{generation, free, now_us()};
    if (node.napi_call_threadsafe_function(events_, event, napi_tsfn_nonblocking) != napi_ok) {
      delete event;
      slot.busy = false;
    }
    return true;
  }

  void set_target(ID3D11RenderTargetView* view, int width, int height) {
    const D3D11_VIEWPORT viewport{0, 0, static_cast<float>(width), static_cast<float>(height), 0, 1};
    context_->OMSetRenderTargets(1, &view, nullptr);
    context_->RSSetViewports(1, &viewport);
  }

  /** Places an image on the picture, in pixels of the picture. */
  void draw(ID3D11ShaderResourceView* image, ID3D11BlendState* blend, float x, float y, float w, float h, UINT source_width, UINT source_height) {
    Quad quad{};
    quad.target[0] = x / width * 2 - 1;
    quad.target[1] = 1 - y / height * 2;
    quad.target[2] = (x + w) / width * 2 - 1;
    quad.target[3] = 1 - (y + h) / height * 2;
    // Source pixels per target pixel beyond one, spread over the four samples.
    quad.spread[0] = std::max(0.f, source_width / w - 1) / 4 / source_width;
    quad.spread[1] = std::max(0.f, source_height / h - 1) / 4 / source_height;
    quad.gain = 5.f / fps_;
    context_->UpdateSubresource(constants_.Get(), 0, nullptr, &quad, 0, 0);
    context_->OMSetBlendState(blend, nullptr, 0xffffffff);
    context_->PSSetShaderResources(0, 1, &image);
    context_->Draw(4, 0);
  }

 public:
  /** A finished frame, or the end of the capture when slot is negative. */
  struct Event {
    uint32_t generation;
    int slot;
    int64_t timestamp;
  };

 private:
  int fps_ = 60;
  DXGI_OUTPUT_DESC output_desc_{};
  ComPtr<ID3D11Device> device_;
  ComPtr<ID3D11DeviceContext> context_;
  ComPtr<IDXGIOutput1> output_;
  ComPtr<IDXGIOutputDuplication> duplication_;
  ComPtr<ID3D11VertexShader> vertex_shader_;
  ComPtr<ID3D11PixelShader> pixel_shader_, change_shader_, advance_shader_, luma_shader_, chroma_shader_;
  ComPtr<ID3D11SamplerState> sampler_;
  ComPtr<ID3D11Buffer> constants_;
  ComPtr<ID3D11Query> done_;
  ComPtr<ID3D11BlendState> paint_blend_, invert_blend_;
  ComPtr<ID3D11Texture2D> desktop_;
  ComPtr<ID3D11ShaderResourceView> desktop_view_;
  UINT desktop_width_ = 0, desktop_height_ = 0;
  /** The finished picture, before it is converted for the encoder. */
  Drawable picture_;
  /** The picture before that, tiny. */
  ComPtr<ID3D11Texture2D> before_;
  ComPtr<ID3D11ShaderResourceView> before_view_;
  /** Where the picture differs from it. */
  Drawable changes_;
  /** How far the scene got its detail: now, and a frame earlier. */
  Drawable scenes_[2];
  ComPtr<ID3D11Texture2D> scene_copy_;
  /** Whether the frame sent last lacks detail, so another has to follow. */
  bool softened_ = false;
  Pointer pointer_;
  Slot slots_[kSlots];
  int last_slot_ = kSlots - 1;
  std::atomic<bool> stopping_{false};
  std::thread thread_;
  napi_threadsafe_function events_ = nullptr;
};

// ---- Node side. Everything below runs on the main thread. ----

static std::unique_ptr<Capture> current;
static uint32_t generations = 0;

/** Slots carry the capture they belong to: one may still be in use when the next capture starts. */
static double slot_id(uint32_t generation, int slot) { return static_cast<double>(generation) * Capture::kSlots + slot; }

static void on_event(napi_env env, napi_value on_frame, void*, void* data) {
  std::unique_ptr<Capture::Event> event(static_cast<Capture::Event*>(data));
  if (!env || !current || current->generation != event->generation) return;
  napi_value undefined, args[3];
  node.napi_get_undefined(env, &undefined);
  if (event->slot < 0) {
    // The function takes a null handle as the end.
    current.reset();
    node.napi_get_null(env, &args[0]);
    node.napi_create_double(env, 0, &args[1]);
    node.napi_create_double(env, 0, &args[2]);
  } else {
    HANDLE handle = current->handle(event->slot);
    node.napi_create_buffer_copy(env, sizeof handle, &handle, nullptr, &args[0]);
    node.napi_create_double(env, slot_id(event->generation, event->slot), &args[1]);
    node.napi_create_double(env, static_cast<double>(event->timestamp), &args[2]);
  }
  node.napi_call_function(env, undefined, on_frame, 3, args, nullptr);
}

static int64_t number(napi_env env, napi_value object, const char* name) {
  napi_value value;
  int64_t result = 0;
  if (node.napi_get_named_property(env, object, name, &value) == napi_ok) node.napi_get_value_int64(env, value, &result);
  return result;
}

static napi_value start(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2], result;
  node.napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  node.napi_get_null(env, &result);
  if (argc < 2) return result;
  const POINT point{static_cast<LONG>(number(env, argv[0], "x")), static_cast<LONG>(number(env, argv[0], "y"))};
  const int64_t width = number(env, argv[0], "width"), height = number(env, argv[0], "height"), fps = number(env, argv[0], "fps");
  if (width < 16 || width > 16384 || height < 16 || height > 16384 || fps < 1 || fps > 240) return result;

  const UINT vendor = static_cast<UINT>(number(env, argv[0], "vendorId")), device = static_cast<UINT>(number(env, argv[0], "deviceId"));

  auto capture = std::make_unique<Capture>(++generations);
  if (!capture->open(point, vendor, device, static_cast<int>(width), static_cast<int>(height), static_cast<int>(fps))) return result;
  napi_value name;
  napi_threadsafe_function events;
  node.napi_create_string_utf8(env, "screen-capture", NAPI_AUTO_LENGTH, &name);
  if (node.napi_create_threadsafe_function(env, argv[1], nullptr, name, 0, 1, nullptr, nullptr, nullptr, on_event, &events) != napi_ok)
    return result;
  HRESULT access = capture->duplicate();
  if (access == E_INVALIDARG && current) {
    // The capture before has the same display.
    current->pause();
    access = capture->duplicate();
    if (FAILED(access)) current->resume();
  }
  if (FAILED(access)) {
    node.napi_release_threadsafe_function(events, napi_tsfn_abort);
    return result;
  }
  current = std::move(capture);
  current->start(events);

  napi_value w, h;
  node.napi_create_object(env, &result);
  node.napi_create_double(env, current->width, &w);
  node.napi_create_double(env, current->height, &h);
  node.napi_set_named_property(env, result, "width", w);
  node.napi_set_named_property(env, result, "height", h);
  return result;
}

static napi_value release(napi_env env, napi_callback_info info) {
  size_t argc = 1;
  napi_value argv[1];
  double id = -1;
  node.napi_get_cb_info(env, info, &argc, argv, nullptr, nullptr);
  if (argc && node.napi_get_value_double(env, argv[0], &id) == napi_ok && id >= 0 && current) {
    const uint64_t value = static_cast<uint64_t>(id);
    if (value / Capture::kSlots == current->generation) current->release(static_cast<int>(value % Capture::kSlots));
  }
  return nullptr;
}

static napi_value stop(napi_env, napi_callback_info) {
  current.reset();
  return nullptr;
}

extern "C" __declspec(dllexport) int32_t node_api_module_get_api_version_v1() { return NAPI_VERSION; }

extern "C" __declspec(dllexport) napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  if (!node.load()) return exports;
  const struct {
    const char* name;
    napi_callback function;
  } functions[] = {{"start", start}, {"release", release}, {"stop", stop}};
  for (const auto& f : functions) {
    napi_value value;
    node.napi_create_function(env, f.name, NAPI_AUTO_LENGTH, f.function, nullptr, &value);
    node.napi_set_named_property(env, exports, f.name, value);
  }
  return exports;
}
