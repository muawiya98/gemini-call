import * as fs from 'fs';
import { WebSocket } from 'ws';
import decodeAudio from 'audio-decode';
import { Logger } from '@nestjs/common';

export class GeminiRealtimeHandler {
  private readonly logger = new Logger(GeminiRealtimeHandler.name);
  private geminiWs: WebSocket;
  private pendingMessages: string[] = [];

  constructor(
    private readonly apiKey: string,
    private readonly voiceInstructions: string,
    private readonly ragEnabled: boolean = false,
  ) {}
  private audioCounter = 1;
  public async start(): Promise<WebSocket> {
    this.geminiWs = new WebSocket(
      `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${this.apiKey}`,
    );
    this.geminiWs.on('open', this.onOpen.bind(this));
    this.geminiWs.on('message', this.onMessage.bind(this));
    this.geminiWs.on('close', this.onClose.bind(this));
    this.geminiWs.on('error', this.onError.bind(this));

    return this.geminiWs;
  }

  private safeSend(message: any) {
    try {
      const msg =
        typeof message === 'string' ? message : JSON.stringify(message);

      if (this.geminiWs?.readyState === WebSocket.OPEN) {
        this.geminiWs.send(msg);
      } else {
        this.logger.warn('Gemini WS not open yet, queueing message...');
        this.pendingMessages.push(msg);
      }
    } catch (err) {
      this.logger.error('Error in safeSend:', err);
    }
  }

  private onOpen() {
    this.logger.log('Connected to Gemini WebSocket');
    // models/gemini-2.5-flash-preview-native-audio-dialog
    // gemini-2.5-flash-exp-native-audio-thinking-dialog
    // gemini-2.5-flash-live-preview
    // gemini-2.0-flash-live-001
    const sessionUpdate = {
      setup: {
        model: 'models/gemini-2.5-flash-preview-native-audio-dialog',
        systemInstruction: {
          parts: [{ text: this.voiceInstructions }],
        },
        generationConfig: {
          temperature: 0.6,
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Enceladus' } },
          },
        },
      },
    };

    this.logger.log('sending session.update');
    this.safeSend(JSON.stringify(sessionUpdate));

    this.sendInitialConversationItem();
  }

  private ulawToLinear(ulawByte: number): number {
    const MULAW_MAX = 0x1fff;
    const MULAW_BIAS = 33;
    ulawByte = ~ulawByte & 0xff;

    let sign = ulawByte & 0x80 ? -1 : 1;
    let exponent = (ulawByte >> 4) & 0x07;
    let mantissa = ulawByte & 0x0f;
    let sample = ((mantissa << 3) + MULAW_BIAS) << (exponent + 2);
    return sign * sample;
  }

  private decodeULaw(base64Chunk: string): Buffer {
    const ulawBuffer = Buffer.from(base64Chunk, 'base64');
    const pcm16Buffer = Buffer.alloc(ulawBuffer.length * 2);

    for (let i = 0; i < ulawBuffer.length; i++) {
      const pcmVal = this.ulawToLinear(ulawBuffer[i]);
      pcm16Buffer.writeInt16LE(pcmVal, i * 2);
    }

    return pcm16Buffer;
  }

  private async sendInitialConversationItem() {
    this.audioCounter = 3;
    const audioPath = `./audio/audio-${this.audioCounter}.wav`;
    const myAudio = fs.readFileSync(audioPath);
    const decoded = await decodeAudio(myAudio);
    const channelData = decoded.getChannelData(0);
    const base64AudioData = this.base64EncodeAudio(channelData);

    let audio = `+Px+eHJ0dHZ4eHp8fv78+Pb49vT29vj8fHx6dHR0dHh6en5+/v7+/Pr49vT09vT2+v5+enZ4dnR2dHZ4fP7+/Pz6+Pr69vb4+v56enh0eHp8+vz+/v78+vb2+Pj8/P58enp6eHZ2cnR4eHz+/PTy8vb2+vr09vr+enRycHJ0dHp6fP789vLy8vj6/Pz4+vx+dnRydnp6fHp8fvr29vb0+A==+vr8/n58eHZ0dHZ4enx8enx+/Pj29vj4+vr6+vx+fHp4eHp8fHx8fv78+Pj4+vz8/Pr6/n54dnh6fHp6enx+/vz8/Pz8/P76+vz+/n5+/v5+fHp6en7+/Pz+/v7+/vz+fn58eHZ4enp6enz+/Pz8+vj2+Pr6/Pr6+vr+/n56enh6enp6fH7+/Pr6/P7+/v78/n5+fnx8fHp6fHz+/Pj09g==9vj8/v7+fnx6eHh2dnR2dnp+/vz6+PLy8vD09vb6/n56eHZ0cnJ0eHh8fvz8/P78+vr29vj2+Px+fHh2eHp8fn7+/v78+vj6/Pz8/Px+fv5+fHp2dHR2eHx+/vz6+Pj4+Pr8/vz6/P5+enh4enx+fn7+fn7+/Pr6+vr8/H58enp6eHh4eHp+/v7+/vz6/Pj4+Pj6/n58eHh8fH5+fn5+/g==/vz6+vz8+vr6+vx+enh2dnh6fHx6fP78+Pj4+Pr4+Pj6/n58eHZydHR2dnh8fv78+vb09PT09Pb4+v5+enh4dnh4enx8fv7+/Pz8/Pr6/P5+enp4dnh4enx+fv78/Pr29vT09PL2+v58enRycm9wcnB0eHz++vr49PLy8vT2/H7+fv7+enh0dHZ4fH7+/vz8+vr4+Pz+/n78/Pr6fnx6eg==fHx+fv78/Pz+/vr6+vx8enZ0dnh8eHh4dnp+/Pr49PLw7u/w9Px8dnRycnZ4dnh4ev78/Pr6+vr69vT0+nx4dnRydHZ4fHx++vj29vj4+Pr6/P5+fnx4dnR2dnZ4en7+/Pr29PT2+Pj8/n5+fH5+fHh2dHZ2dnp+/Pj29vb09vj4+vz+/n58enp6fHx6enx+/Pr69vb29Pj6fnx6eHRwcg==eHp6enx+/n5+/vr4+Pz8/Pz8fnx8eHZ6enx8fv78+vb29vT4+vj4+vz+fHp4dnR0dnR2enz+/v78+vr8+vr8/Pz+/v5+fn58enp6/vb2+Pj8/Pr6+vx+enp6enh4dnh4eHx+fv7++Pb2+vz8/Pr6/H56enh6fH7+/v5+fv76+Pb09vr8fn58fHx6fHp4fv7+fHh4ev76/Pz+/v7+/nx6dg==dHR2enx++vb4+vr69vT08vL2+vz+fnx4dnZ0dHZ4en58fP76+Pj6+vr6/Pz8/n56eHh2dHZ4en5+/vz49vb2+Pr4/P7+/n56en58enp6fv78/Pz8/Pr6+Px+eHZ4enx6eHh4dHZ8/vz6+vr49vb27+/y9vx+enp4enp4fHx8fHp6eHp+/v7+/n5+fHx8enp6fH5+fvz6+vr6+vb29PL0+A==/H56dnRydHh4fP7+/Pz+/Pr6+vj6/Pz+fnh2dHZ4dnZ2eHp8/vz49vTw8vL09vj6/nx6eHZ2dHR0dnh+/Pr49PT09Pb2+P56eHR0dHJ0dnh4fHx+/Pb49vDy9Pb4/v5+enZ0cnJ2eHx+/vr29vLv7/L09vb6fnh0cnJycnR0dHh6fn7+/Pz6+Pj4+Pj6fnp6eHh4eHx+/vz6+Pb29vT09g==+Pz+fnx8dnR0dnZ4eHh8fv78+vz8/Pz8/P7+/v7+fn5+fn58fH5+/vz4+vr6+Pj6/n58enp6enp4eHh2eHz+/Pz6+Pb09vb6/np6eHh4eHp8fnx+/v78+vj2+Pj6+vz8/P5+enp4enp8fP7+/Pz8/P7+/Pr8/v7+/n58enZ0cHJ2eH78+Pb4/P78+vj4/Pz8/v7+enp4dHJ0en7++Pb2+A==+Pr8/n5+fn5+fn58enZ2dnh8fv78+vz8/Pr6+vr6/P5+/n5+fnx6enx+/vz8/P7+/Pz8/P7+fnx6eHh4eHh6fH5+/vz+fn7++Pb29vj6/H58fHp6enp8fvz6+vr8+vr8+vr6/P5+fHh2dHR0dHh8fH7+/vz8+PT09vj4+vz+fHh4dnZ2eHx+/Pr6+Pb2+Pb09vj+fHp4eHZ0cnJydnh+/A==+vj29PT29vb4/H58enh4dHR0dnh6/vr2+Pj29PL09vb6fnp2dnZ2cnByeHx+/Pz6+Pr6+PT29vj8fnp0cnJ0cm9wePz49vT09PLy8O/w9Pr8fnx4dHBvb3BydHh8/Pj4+Pj6+vz8/v5+eHZ2dnJydnh8fv728u/v7/Dy9vj6/H54dHJ0cnJ2dnh6/vj08PDv8PT4/Hx6dnRwb25ucHR4fg==/vj29PT29Pb29vj4/H58enh2eHz+/P7+/Pjy8vLy+Px+fHp4eHRwb29wcHR4en5+/vz69vb29vj6+vj4+vj6/H56dnR2fPz8+vr6+vr49vr+fHp6dnBvdHh6fH7+/Pr6+Pj49vj4/H58en5+/Pz+/n78/Pz+/n58/v5+fnx8eHZ2dnh+/vx+eHZ4eHh8fvr29vb2+v7+/v7+fHp6enx+/A==+Pj8/v7+/Pz8/Pj4+vr8/v5+fn58fHx8fHx+/P5+fnp6fn7++Pb49Pb4+vz8/P58enhycHBydHJ0en78+vbv7u/y8PL09vx+eHBubW1ub290fHp4fPz49vTy8vT2+Pr8enZ6eHZ2eHr++vr8/Pr69vT2+Pb2+v5+fH5+fHp2dHR2eHp8/vz6+vj4+PT0+Pby9vr6/Hx4cG9vb3R2ev5+fg==fHh6eHp8/Pj09vr4+vr8+vj8/n58fHp6enp8fH5+/v5+fPz4+v5+fn5+fn7++vr6+vz8/v5+fn58eHJycG9wdHZ6+vTw7+7u7evt7/T6fnRvb29vcHJ0eHx+/Pr8/Pr+fv7+/Pz29vx6eHp6/vr+fn7+/v72+vz49vj69vb49vj6/nx6fn7+fHh2dnp2dnh4enp8fnp4enh4enx+/nx8fg==/vz8+vj4+vr6+vz8/Pj49PDw9Pj4+P5+enh2b25vcG5yenh4fP5+/PLv7/b4+v7+fn58fHp6enr++vr6+vz49vj6/Pj6+Ph+enZ6dnJ0cHBydnz++vr8fH7+/Pb09Pj+enh4dnJ0dnZ6fvz49vT09vb49vb49vj6+vx+fHp6enr+/Pp+dG9vcnz49PLw9Pj8fnZycnJ0enp+/v7+/vz8+A==+Pj2/Pz6/Pr49Pp8dnByeHp8+vr49vj8/n5wbWpsevbs6OfvfGxjY2p09Onl4uXs/nBpYWFoeurd2dvjemBXVVtr7d/d5O58bmxydnRvcHzy6OTo8HhvbG52/vb09v52dHh++vj6/nx8fvr49vj8fHp4ev76+Pj6/nx6en7+/P7+fn58fHx+fnx+fv7+/v5+fn5+fnx6fH76+Pr+fHp4fA==/Pr4+v56eHZ4fP7+/Pz8/Pz+fnx8fHx+/vz+/nx8fHz+/Pz8/v5+fv7+/Pz8/n5+fn7+/Pr6+vz+fnx8fv7+/v5+fn5+fn5+fn58fHx+/v78/Pz8/nhycnR++PLy9vx8enr89PL09vr4+Pp+fHZwbWtudnx6cnB0+Onk5+78dnR4fv7+enh6fHx2cG9yfPjy7/L4+Pj29vx6dHR4fvz8/g==/n5+fv7+/vz6+Pb4/Pr8fnx4dnZ4eHp+/n58fv78+vz8/n5+fn5+fn5+fn5+fn78/Pz8/v5+fHp6fHx+/v7++vz+fnx8fv7+fn5+/vr6+v7+fnp4enp8fH5+/v789vT28vL0/Hx2cnJvcnZydHZ2eH78+Pb08vb6+Pr6/H58fP78/Pz8/Pz8fHx8eHz6+Pj6+vr8/Pz+fvz2/H58/v5+fg==/Pz6+vz+fnZ0dHR0dHZ4enx+/vz8+vr6/Px8en58enR0cm50en78+vr6+Pr6/v78/Pz6+vr69PT09vj+fHx8fHx8fHx4eHz88vLy8vh8enr+/P7+/n58fHx8fn54fH5+/v7+/n5+fn5+enh+en78fHx8/Pr29Pb2+vx+fHx6dnJvb3JweHp8+vb08vj09Pb49PT4/H58enh4eHp6enZ2eA==evz+/vz8/Pz8+vz8/v7+enh4enp4eHr8+vj28u7y+Pr8/v78enh2dnZ2eHZ2ev76+vj4+P58fnh2fP749vj4+vz+/n78+nx0cnR4fH78/Pz8/Pz49vj09vj8+n50cHBwcnRycnh6fvz+fH7+/Pr4+Pb4+Pj69vb+fn58fHx8fHh4enx6fvb08vT09Pj6/P5+/v5+fP78+vr8/n78+Pr8eg==dnBwdHR2eHp6fH7+/vx+fHh2eH749vT6/vj6/Hx6fHp6enp8fnp6fPz4+Pb2/H5+fn5+fn76/n5+fv5+/vr08vT29Pb+/v58enh2dnZycHR2fvz27+/w8vT8fHp4dnR4enh4enx8eHp8fnp6eHj+/Pr4+Pb4/n7+/v5+/vr4+vb29vr29vr8fnh0eH5+fvz29v58fHx6fv5+fHx6enp6eg==dnR2eP78+vr6+vz8+Pb4/P5+/v5+/Pz6/P5+fHx6eHh4eHh+enR0cnRycnh8fHz++vb6+vjy8PLy9Pb+fHz+/n5+fnp8/v78/Pz49vLy9Pb6+Pp+fHp4cG5vdnp6/Pj2/H78/P5+enh4dHJ0fHx6fvz69PLy8vT29vb6/n58eHZwcHJ0enp8+vp+fv769vT08PD0+vz+fHh2dnZ2dnh6dg==`;

    const mulawBuffer = Buffer.from(audio, 'base64'); // Twilio gives μ-law audio as base64
    const pcm16 = this.mulawToPcm16(mulawBuffer); // Convert μ-law → PCM16
    const base64Pcm = this.pcm16ToBase64(pcm16); // Encode PCM16 as base64 for Gemini

    this.logger.log(`in sendInitialConversationItem`);
    this.safeSend({
      realtimeInput: {
        audio: {
          mimeType: 'audio/pcm',
          data: base64AudioData, // Use the original audio string
        },
      },
    });
    this.safeSend({
      realtimeInput: {
        audioStreamEnd: true,
      },
    });

    await new Promise((resolve) => setTimeout(resolve, 100));

    this.safeSend({
      clientContent: {
        turns: [
          {
            role: 'user',
            parts: [
              {
                text: 'Please respond to the audio you just received.',
              },
            ],
          },
        ],
        turnComplete: true,
      },
    });
  }

  private mulawToPcm16(mulawBuffer: Buffer): Int16Array {
    const MULAW_MAX = 0x1fff;
    const BIAS = 0x84;
    const pcm16 = new Int16Array(mulawBuffer.length);

    for (let i = 0; i < mulawBuffer.length; i++) {
      let muLawByte = ~mulawBuffer[i];
      let sign = muLawByte & 0x80 ? -1 : 1;
      let exponent = (muLawByte >> 4) & 0x07;
      let mantissa = muLawByte & 0x0f;
      let sample = ((mantissa << 4) + BIAS) << (exponent + 3);
      pcm16[i] = sign * (sample > MULAW_MAX ? MULAW_MAX : sample);
    }
    return pcm16;
  }

  private pcm16ToBase64(pcm16: Int16Array): string {
    return Buffer.from(pcm16.buffer).toString('base64');
  }

  private floatTo16BitPCM(float32Array: Float32Array): ArrayBuffer {
    const buffer = new ArrayBuffer(float32Array.length * 2);
    const view = new DataView(buffer);
    let offset = 0;
    for (let i = 0; i < float32Array.length; i++, offset += 2) {
      let s = Math.max(-1, Math.min(1, float32Array[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    }
    return buffer;
  }

  private base64EncodeAudio(float32Array: Float32Array): string {
    const arrayBuffer = this.floatTo16BitPCM(float32Array);
    let binary = '';
    let bytes = new Uint8Array(arrayBuffer);
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      let chunk = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode.apply(null, chunk as any);
    }
    return Buffer.from(binary, 'binary').toString('base64');
  }

  private async onMessage(data: WebSocket.RawData) {
    try {
      // this.logger.log(`the data: ${data}`);
      const response = JSON.parse(data.toString());

      Object.keys(response).forEach((key) => {
        switch (key) {
          case 'setupComplete':
            this.logger.log('1 Handling setupComplete...');
            break;
          case 'serverContent':
            Object.keys(response.serverContent).forEach((keycon) => {
              switch (keycon) {
                case 'modelTurn':
                  this.logger.log(`2.1- Handling modelTurn...`);

                  const res =
                    response.serverContent.modelTurn.parts[0].inlineData.data;
                  const base64Audio = this.base64EncodeAudio(res);
                  break;
                case 'generationComplete':
                  this.logger.log(`2.2- Handling generationComplete...`);
                  break;
                case 'turnComplete':
                  this.logger.log(`2.3- Handling turnComplete...`);
                  break;
                default:
                  this.logger.log(`2.4 Unhandled message type: ${keycon}`);
                  break;
              }
            });

            break;
          case 'usageMetadata':
            this.logger.log(`3 Handling usageMetadata...`);
            break;
          default:
            this.logger.log(`4 Unhandled message type: ${key}`);
            break;
        }
      });
    } catch (err) {
      this.logger.error('Error parsing Gemini message:', err);
    }
  }

  private async onError(err: any) {
    this.logger.error('Gemini WS Error:', err);
  }

  private onClose(code, reason) {
    this.logger.error(`Gemini WebSocket closed: ${code} ${reason.toString()}`);
  }
}
