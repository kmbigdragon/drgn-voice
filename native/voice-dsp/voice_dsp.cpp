// Real-time microphone processing: high-pass filter, noise suppression (RNNoise
// here, or DeepFilterNet outside), voice gate and level metering. Compiled to
// WebAssembly and driven from an AudioWorklet, so nothing here may allocate
// after vd_init().

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>

extern "C" {
#include "rnnoise.h"
}

#ifdef __EMSCRIPTEN__
#define EXPORT extern "C" __attribute__((used, visibility("default")))
#define IMPORT(name) extern "C" __attribute__((import_module("env"), import_name(name)))
#else
#define EXPORT extern "C"
#define IMPORT(name) extern "C"
#endif

// Runs DeepFilterNet on a frame (480 samples, -1 to 1) in place. It is a module
// of its own (native/deep-filter), which the worklet connects.
IMPORT("deep_filter") void deep_filter(float* frame);

namespace {

constexpr int kSampleRate = 48000;
constexpr int kFrame = 480;        // 10 ms, fixed by RNNoise
constexpr int kMaxBlock = 1024;    // largest block the host may pass
constexpr float kPcmScale = 32768; // RNNoise works in 16-bit units
constexpr float kPi = 3.14159265358979f;

constexpr int framesFor(int milliseconds) { return milliseconds / 10; }

constexpr int kDeepLag = 3; // frames that DeepFilterNet's output is behind its input

enum class Denoiser { None = 0, RNNoise = 1, DeepFilter = 2 };
enum class Gate { Closed = 0, Voice = 1, Open = 2 };

// Second order Butterworth high-pass that removes desk rumble and DC offset.
class HighPass {
 public:
  explicit HighPass(float cutoff) {
    const float k = std::tan(kPi * cutoff / kSampleRate);
    const float norm = 1 / (1 + k * std::sqrt(2.0f) + k * k);
    b0_ = norm;
    a1_ = 2 * (k * k - 1) * norm;
    a2_ = (1 - k * std::sqrt(2.0f) + k * k) * norm;
  }

  float operator()(float x) {
    const float y = b0_ * x + z1_;
    z1_ = -2 * b0_ * x - a1_ * y + z2_;
    z2_ = b0_ * x - a2_ * y;
    return y;
  }

 private:
  float b0_, a1_, a2_, z1_ = 0, z2_ = 0;
};

class Fifo {
 public:
  void push(const float* data, int n) {
    for (int i = 0; i < n; ++i) buffer_[(write_ + i) & kMask] = data[i];
    write_ += n;
  }
  void pop(float* data, int n) {
    for (int i = 0; i < n; ++i) data[i] = buffer_[(read_ + i) & kMask];
    read_ += n;
  }
  int size() const { return static_cast<int>(write_ - read_); }

 private:
  static constexpr unsigned kMask = 4095;
  static_assert(kMask + 1 > 2 * kMaxBlock + 2 * kFrame);
  std::array<float, kMask + 1> buffer_{};
  unsigned write_ = 0, read_ = 0;
};

class VoiceProcessor {
 public:
  VoiceProcessor() : rnnoise_(rnnoise_create(nullptr)) {
    // Enough silence up front that output never runs dry, whatever the block
    // size: the worst case is one frame minus one sample of pending input.
    const std::array<float, kFrame> silence{};
    output_.push(silence.data(), kFrame);
  }

  std::array<float, kMaxBlock> block{};

  void configure(Denoiser denoiser, Gate gate, float thresholdDb) {
    denoiser_ = denoiser;
    gate_ = gate;
    thresholdDb_ = thresholdDb;
  }

  void process(int n) {
    n = std::clamp(n, 0, kMaxBlock);
    input_.push(block.data(), n);
    while (input_.size() >= kFrame) processFrame();
    output_.pop(block.data(), n);
  }

  float levelDb() const { return levelDb_; }
  bool transmitting() const { return hold_ > 0; }

 private:
  void processFrame() {
    std::array<float, kFrame> frame;
    input_.pop(frame.data(), kFrame);
    for (float& s : frame) s = highPass_(s);

    const float voice = denoise(frame);

    float energy = 0;
    for (const float s : frame) energy += s * s;
    const float db = 10 * std::log10(energy / kFrame + 1e-10f);
    levelDb_ = std::max(db, levelDb_ - 1.5f); // instant attack, slow release

    updateGate(db, voice);

    // Ramp over the frame instead of switching, which would click.
    const float target = hold_ > 0 ? 1.0f : 0.0f;
    const float step = (target - gain_) / kFrame;
    for (float& s : frame) {
      gain_ += step;
      s = std::clamp(s * gain_, -1.0f, 1.0f);
    }
    gain_ = target;
    output_.push(frame.data(), kFrame);
  }

  // Returns how likely the frame is speech, as far as the network tells.
  // While muted the networks are skipped, which makes a muted mic almost free.
  float denoise(std::array<float, kFrame>& frame) {
    const bool closed = gate_ == Gate::Closed;
    if (denoiser_ == Denoiser::DeepFilter) {
      // Its last frames come out after the gate has closed. They still belong
      // to what was said before, and must not turn up when it opens again.
      pending_ = closed ? std::max(pending_ - 1, 0) : kDeepLag + 1;
      if (pending_ > 0) {
        if (closed) frame.fill(0);
        deep_filter(frame.data());
      }
      return 1;
    }
    pending_ = 0;
    if (denoiser_ == Denoiser::None || closed) return 1;
    for (float& s : frame) s *= kPcmScale;
    const float voice = rnnoise_process_frame(rnnoise_, frame.data(), frame.data());
    for (float& s : frame) s /= kPcmScale;
    return voice;
  }

  void updateGate(float db, float voice) {
    switch (gate_) {
      case Gate::Closed:
        if (pending_ == 0) hold_ = 0;
        break;
      case Gate::Open:
        hold_ = 1;
        break;
      case Gate::Voice: {
        // Opening needs confidence, staying open does not, so word endings
        // and short pauses are not cut off.
        const bool open = hold_ > 0;
        const bool speech = db > thresholdDb_ - (open ? 6 : 0) && voice > (open ? 0.25f : 0.5f);
        hold_ = speech ? framesFor(350) : std::max(hold_ - 1, 0);
        break;
      }
    }
  }

  DenoiseState* rnnoise_;
  HighPass highPass_{80};
  Fifo input_, output_;
  Denoiser denoiser_ = Denoiser::RNNoise;
  int pending_ = 0;
  Gate gate_ = Gate::Closed;
  float thresholdDb_ = -60;
  float levelDb_ = -100;
  float gain_ = 0;
  int hold_ = 0;
};

VoiceProcessor* processor = nullptr;

} // namespace

// Returns the shared sample block: write input there, call vd_process, read
// the output from the same place.
EXPORT float* vd_init() {
  if (processor == nullptr) processor = new VoiceProcessor();
  return processor->block.data();
}

EXPORT void vd_configure(int denoiser, int gate, float thresholdDb) {
  processor->configure(static_cast<Denoiser>(std::clamp(denoiser, 0, 2)), static_cast<Gate>(std::clamp(gate, 0, 2)), thresholdDb);
}

EXPORT void vd_process(int samples) { processor->process(samples); }
EXPORT float vd_level_db() { return processor->levelDb(); }
EXPORT int vd_transmitting() { return processor->transmitting() ? 1 : 0; }
