/* ============================================================================
   Gemini Live API Real-Time Voice Engine (WebSocket BidiGenerateContent)
   - Endpoint: v1beta BidiGenerateContent (models/gemini-live-1 default)
   - Input Audio: 16 kHz, 16-bit signed LE mono PCM (base64)
   - Output Audio: 24 kHz, 16-bit signed LE mono PCM playback queue
   - Supports Push-to-Talk (manual VAD: activityStart / activityEnd)
     AND Hands-Free (automatic VAD with generous silence window)
   - Seamless open-duration sessions via sessionResumption + slidingWindow
   - Optional local MediaRecorder voice sample capture (for monthly archive)
   ============================================================================ */

const WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
  return new Int16Array(bytes.buffer);
}

function downsampleTo16kPCM(float32, inputRate) {
  const targetRate = 16000;
  if (inputRate === targetRate) {
    const out = new Int16Array(float32.length);
    for (let i = 0; i < float32.length; i++) {
      const s = Math.max(-1, Math.min(1, float32[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }
  const ratio = inputRate / targetRate;
  const newLen = Math.round(float32.length / ratio);
  const out = new Int16Array(newLen);
  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < newLen) {
    const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer && i < float32.length; i++) {
      accum += float32[i];
      count++;
    }
    const sample = count > 0 ? Math.max(-1, Math.min(1, accum / count)) : 0;
    out[offsetResult] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    offsetResult++;
    offsetBuffer = nextOffsetBuffer;
  }
  return out;
}

export class GeminiLiveEngine {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.ws = null;
    this.mediaStream = null;
    this.inputCtx = null;
    this.outputCtx = null;
    this.sourceNode = null;
    this.processorNode = null;
    this.gainNode = null;

    this.nextPlayTime = 0;
    this.activeSources = new Set();
    this.isSpeaking = false;
    this.isConnected = false;
    this.isClosingIntentionally = false;
    this.pttActive = false;
    this.interactionMode = 'ptt'; // 'ptt' | 'handsfree'
    this.resumptionHandle = null;
    this.config = null;

    this.userLevel = 0;
    this.aiLevel = 0;

    this.transcript = [];
    this._currentUserBuf = '';
    this._currentAiBuf = '';
    this._auditWaiter = null;
    this._auditBuf = '';

    // Optional voice sample recording
    this.mediaRecorder = null;
    this.sampleChunks = [];
    this.isRecordingSample = false;
    this.sampleStartedAt = 0;
  }

  async start(config) {
    this.config = config;
    this.interactionMode = config.interactionMode || 'ptt';
    this.isClosingIntentionally = false;
    this.transcript = [];
    this._currentUserBuf = '';
    this._currentAiBuf = '';
    this.resumptionHandle = null;

    // 1. Capture microphone with clean voice processing
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Microphone access requires HTTPS or localhost in this browser.');
    }
    this.mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });

    // 2. Setup audio contexts
    this.inputCtx = new (window.AudioContext || window.webkitAudioContext)();
    this.outputCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 24000 });
    await this.inputCtx.resume();
    await this.outputCtx.resume();

    this._setupMicPipeline();

    // 3. Connect WebSocket
    await this._openSocket(false);
  }

  _setupMicPipeline() {
    this.sourceNode = this.inputCtx.createMediaStreamSource(this.mediaStream);
    // 4096 frames gives steady low-overhead streaming on Android tablets
    const bufferSize = 4096;
    this.processorNode = this.inputCtx.createScriptProcessor(bufferSize, 1, 1);
    const silentGain = this.inputCtx.createGain();
    silentGain.gain.value = 0;

    this.processorNode.onaudioprocess = (event) => {
      const channel = event.inputBuffer.getChannelData(0);
      // Compute RMS level for visualizer
      let sum = 0;
      for (let i = 0; i < channel.length; i++) sum += channel[i] * channel[i];
      const rms = Math.sqrt(sum / channel.length);

      const shouldSend =
        this.isConnected &&
        this.ws &&
        this.ws.readyState === WebSocket.OPEN &&
        (this.interactionMode === 'handsfree' || this.pttActive);

      this.userLevel = shouldSend ? Math.min(1, rms * 5.5) : 0;

      if (!shouldSend) return;

      const pcm16 = downsampleTo16kPCM(channel, this.inputCtx.sampleRate);
      const b64 = arrayBufferToBase64(pcm16.buffer);
      try {
        this.ws.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                data: b64,
                mimeType: 'audio/pcm;rate=16000'
              }
            }
          })
        );
      } catch {
        // socket closing
      }
    };

    this.sourceNode.connect(this.processorNode);
    this.processorNode.connect(silentGain);
    silentGain.connect(this.inputCtx.destination);
    this.gainNode = silentGain;
  }

  _openSocket(isResume) {
    return new Promise((resolve, reject) => {
      const url = `${WS_BASE}?key=${encodeURIComponent(this.config.apiKey)}`;
      const ws = new WebSocket(url);
      this.ws = ws;
      let settled = false;

      ws.onopen = () => {
        const setup = {
          model: `models/${this.config.model || 'gemini-live-1'}`,
          generationConfig: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: {
                  voiceName: this.config.voiceName || 'Puck'
                }
              }
            }
          },
          systemInstruction: {
            parts: [{ text: this.config.systemInstruction }]
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          contextWindowCompression: {
            slidingWindow: {}
          },
          sessionResumption: this.resumptionHandle
            ? { handle: this.resumptionHandle }
            : {}
        };

        if (this.interactionMode === 'ptt') {
          setup.realtimeInputConfig = {
            automaticActivityDetection: { disabled: true }
          };
        } else {
          setup.realtimeInputConfig = {
            automaticActivityDetection: {
              disabled: false,
              silenceDurationMs: 1300
            }
          };
        }

        ws.send(JSON.stringify({ setup }));
      };

      ws.onmessage = async (event) => {
        try {
          const text = event.data instanceof Blob ? await event.data.text() : event.data;
          const msg = JSON.parse(text);
          if (msg.setupComplete) {
            this.isConnected = true;
            this.cb.onState?.(isResume ? 'reconnected' : 'ready');
            if (!isResume) {
              // Trigger natural opening greeting from AI immediately (avoids 120s inactivity timeout too)
              this._sendKickoffPrompt();
            }
            if (!settled) {
              settled = true;
              resolve();
            }
            return;
          }
          this._handleServerMessage(msg);
        } catch (err) {
          console.error('Gemini Live parse error:', err);
        }
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          reject(new Error('Could not connect to Gemini Live API. Check your API key and internet connection.'));
        }
      };

      ws.onclose = (ev) => {
        this.isConnected = false;
        if (!settled) {
          settled = true;
          reject(new Error(ev.reason || `Connection closed (code ${ev.code}).`));
          return;
        }
        if (this.isClosingIntentionally) return;

        // Auto-resume seamlessly if we have a resumption handle (open-ended sessions!)
        if (this.resumptionHandle && !this._auditWaiter) {
          this.cb.onState?.('reconnecting');
          setTimeout(() => {
            if (!this.isClosingIntentionally) {
              this._openSocket(true).catch((err) => {
                this.cb.onError?.(err.message);
              });
            }
          }, 500);
        } else {
          this.cb.onError?.(ev.reason || `Session ended unexpectedly (code ${ev.code}).`);
        }
      };
    });
  }

  _sendKickoffPrompt() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: 'Please greet me warmly in a natural General American accent at our calm ~80% speaking pace, briefly set up the topic or scenario in 1–2 sentences, and ask me your first open-ended question.'
                }
              ]
            }
          ],
          turnComplete: true
        }
      })
    );
  }

  _handleServerMessage(msg) {
    // Save latest session resumption handle for seamless long calls
    if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate.newHandle) {
      this.resumptionHandle = msg.sessionResumptionUpdate.newHandle;
    }

    // Proactive reconnect before server disconnects
    if (msg.goAway && !this.isClosingIntentionally && this.resumptionHandle && !this._auditWaiter) {
      this.cb.onState?.('reconnecting');
      const oldWs = this.ws;
      this._openSocket(true)
        .then(() => {
          try { oldWs?.close(1000, 'Resuming'); } catch {}
        })
        .catch(() => {});
      return;
    }

    const sc = msg.serverContent;
    if (!sc) return;

    if (sc.interrupted) {
      this._stopAllPlayback();
      this.cb.onState?.('listening');
    }

    // User speech transcript
    if (sc.inputTranscription?.text) {
      this._currentUserBuf += sc.inputTranscription.text;
      this.cb.onTranscriptInterim?.('user', this._currentUserBuf);
    }

    // AI speech transcript
    if (sc.outputTranscription?.text) {
      if (this._auditWaiter) {
        this._auditBuf += sc.outputTranscription.text;
      } else {
        this._currentAiBuf += sc.outputTranscription.text;
        this.cb.onTranscriptInterim?.('ai', this._currentAiBuf);
      }
    }

    // Audio chunks or direct text
    if (sc.modelTurn?.parts) {
      for (const part of sc.modelTurn.parts) {
        if (this._auditWaiter && part.text) {
          this._auditBuf += part.text;
          continue;
        }
        if (part.inlineData?.data && !this._auditWaiter) {
          this._enqueueAudio(part.inlineData.data);
        }
      }
    }

    if (sc.turnComplete || sc.generationComplete) {
      if (this._auditWaiter) {
        const done = this._auditWaiter;
        this._auditWaiter = null;
        done(this._auditBuf.trim());
        return;
      }
      this._flushTranscriptBuffers();
      if (sc.turnComplete && !this.isSpeaking) {
        this.cb.onState?.(this.interactionMode === 'handsfree' ? 'listening' : 'ready');
      }
    }
  }

  _flushTranscriptBuffers() {
    if (this._currentUserBuf.trim()) {
      const entry = { role: 'user', text: this._currentUserBuf.trim(), ts: Date.now() };
      this.transcript.push(entry);
      this.cb.onTranscriptFinal?.(entry);
      this._currentUserBuf = '';
    }
    if (this._currentAiBuf.trim()) {
      const entry = { role: 'ai', text: this._currentAiBuf.trim(), ts: Date.now() };
      this.transcript.push(entry);
      this.cb.onTranscriptFinal?.(entry);
      this._currentAiBuf = '';
    }
  }

  _enqueueAudio(base64) {
    if (!this.outputCtx) return;
    const pcm16 = base64ToInt16Array(base64);
    const float32 = new Float32Array(pcm16.length);
    let sum = 0;
    for (let i = 0; i < pcm16.length; i++) {
      const v = pcm16[i] / 32768;
      float32[i] = v;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / Math.max(1, float32.length));
    this.aiLevel = Math.min(1, rms * 4.5);

    const buffer = this.outputCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(float32, 0);

    const src = this.outputCtx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.outputCtx.destination);

    const now = this.outputCtx.currentTime;
    if (this.nextPlayTime < now + 0.04) this.nextPlayTime = now + 0.06;
    src.start(this.nextPlayTime);
    this.nextPlayTime += buffer.duration;

    this.activeSources.add(src);
    this.isSpeaking = true;
    this.cb.onState?.('speaking');

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0) {
        this.isSpeaking = false;
        this.aiLevel = 0;
        if (!this.pttActive && !this.isClosingIntentionally) {
          this.cb.onState?.(this.interactionMode === 'handsfree' ? 'listening' : 'ready');
        }
      }
    };
  }

  _stopAllPlayback() {
    for (const src of this.activeSources) {
      try { src.stop(); } catch {}
    }
    this.activeSources.clear();
    this.isSpeaking = false;
    this.aiLevel = 0;
    if (this.outputCtx) this.nextPlayTime = this.outputCtx.currentTime;
  }

  startPTT() {
    if (!this.isConnected || this.interactionMode !== 'ptt' || this.pttActive) return;
    // Allow user to barge in / stop AI cleanly when starting to speak
    if (this.isSpeaking) this._stopAllPlayback();
    this.pttActive = true;
    try {
      this.ws?.send(JSON.stringify({ realtimeInput: { activityStart: {} } }));
    } catch {}
    this.cb.onState?.('recording');
  }

  stopPTT() {
    if (!this.pttActive) return;
    this.pttActive = false;
    this.userLevel = 0;
    try {
      this.ws?.send(JSON.stringify({ realtimeInput: { activityEnd: {} } }));
    } catch {}
    this.cb.onState?.('thinking');
  }

  async switchInteractionMode(newMode) {
    if (newMode === this.interactionMode) return;
    this.pttActive = false;
    this.interactionMode = newMode;
    this._flushTranscriptBuffers();
    // Reconnect smoothly using session handle so VAD config updates cleanly
    if (this.isConnected && this.ws) {
      const oldWs = this.ws;
      this.cb.onState?.('reconnecting');
      await this._openSocket(true);
      try { oldWs.close(1000, 'Mode switched'); } catch {}
    }
  }

  /* Optional local voice sample recording (for comparing progress months later) */
  startSampleRecording() {
    if (!this.mediaStream || this.isRecordingSample) return false;
    if (typeof MediaRecorder === 'undefined') return false;
    this.sampleChunks = [];
    const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((m) =>
      MediaRecorder.isTypeSupported(m)
    );
    this.mediaRecorder = mime
      ? new MediaRecorder(this.mediaStream, { mimeType: mime })
      : new MediaRecorder(this.mediaStream);
    this.mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.sampleChunks.push(e.data);
    };
    this.mediaRecorder.start(250);
    this.isRecordingSample = true;
    this.sampleStartedAt = Date.now();
    return true;
  }

  stopSampleRecording() {
    return new Promise((resolve) => {
      if (!this.isRecordingSample || !this.mediaRecorder) {
        resolve(null);
        return;
      }
      const durationSec = Math.max(1, Math.round((Date.now() - this.sampleStartedAt) / 1000));
      const mimeType = this.mediaRecorder.mimeType || 'audio/webm';
      this.mediaRecorder.onstop = () => {
        const blob = new Blob(this.sampleChunks, { type: mimeType });
        this.sampleChunks = [];
        this.isRecordingSample = false;
        resolve({ blob, durationSec, mimeType });
      };
      try {
        this.mediaRecorder.stop();
      } catch {
        this.isRecordingSample = false;
        resolve(null);
      }
    });
  }

  async requestDeliveryAudit(timeoutMs = 7000) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return '';
    if (this.transcript.filter((t) => t.role === 'user').length === 0) return '';
    this._stopAllPlayback();
    this._auditBuf = '';
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this._auditWaiter = null;
        resolve(this._auditBuf.trim());
      }, timeoutMs);
      this._auditWaiter = (text) => {
        clearTimeout(timer);
        resolve(text);
      };
      try {
        this.ws.send(
          JSON.stringify({
            clientContent: {
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: '[SYSTEM_END_DELIVERY_AUDIT] Summarize in 4 concise bullet points what you actually heard about the learner’s spoken delivery during this session: (1) Pronunciation clarity and any specific mispronounced words, (2) Speaking pace and pauses, (3) Filler words or hesitation patterns, (4) Intonation, stress, and vocal confidence. Do not greet.'
                    }
                  ]
                }
              ],
              turnComplete: true
            }
          })
        );
      } catch {
        clearTimeout(timer);
        this._auditWaiter = null;
        resolve('');
      }
    });
  }

  async stop() {
    this.isClosingIntentionally = true;
    this.pttActive = false;
    this._flushTranscriptBuffers();
    this._stopAllPlayback();

    const sample = this.isRecordingSample ? await this.stopSampleRecording() : null;

    if (this.ws) {
      try { this.ws.close(1000, 'Session finished'); } catch {}
      this.ws = null;
    }
    if (this.processorNode) {
      try { this.processorNode.disconnect(); } catch {}
      this.processorNode = null;
    }
    if (this.sourceNode) {
      try { this.sourceNode.disconnect(); } catch {}
      this.sourceNode = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.inputCtx) {
      try { await this.inputCtx.close(); } catch {}
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      try { await this.outputCtx.close(); } catch {}
      this.outputCtx = null;
    }
    this.isConnected = false;

    return {
      transcript: this.transcript,
      sample
    };
  }
}
