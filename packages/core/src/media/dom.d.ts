// Standard WebRTC and capture fields that TypeScript's DOM typings lack.

interface RTCRtpEncodingParameters {
  codec?: RTCRtpCodec
  scalabilityMode?: string
}

interface DisplayMediaStreamOptions {
  systemAudio?: 'include' | 'exclude'
  selfBrowserSurface?: 'include' | 'exclude'
  surfaceSwitching?: 'include' | 'exclude'
  monitorTypeSurfaces?: 'include' | 'exclude'
}

interface MediaTrackConstraintSet {
  restrictOwnAudio?: ConstrainBoolean
  suppressLocalAudioPlayback?: ConstrainBoolean
}

interface RTCInboundRtpStreamStats {
  decoderImplementation?: string
  powerEfficientDecoder?: boolean
}

interface RTCOutboundRtpStreamStats {
  encoderImplementation?: string
  powerEfficientEncoder?: boolean
  qualityLimitationReason?: string
}
