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
      this.logger.log(
        `Gemini WebSocket state: ${this.geminiWs?.readyState} :: ${WebSocket.OPEN}`,
      );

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

  private async sendInitialConversationItem() {
    const audioPath = `./audio/audio-${this.audioCounter}.wav`;

    const myAudio = fs.readFileSync(audioPath);
    const decoded = await decodeAudio(myAudio);
    const channelData = decoded.getChannelData(0);
    const base64AudioData = this.base64EncodeAudio(channelData);

    this.logger.log(`in sendInitialConversationItem`);
    this.safeSend({
      realtimeInput: {
        audio: {
          mimeType: 'audio/pcm',
          data: base64AudioData,
        },
      },
    });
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
            Object.keys(response.serverContent).forEach(async (keycon) => {
              switch (keycon) {
                case 'modelTurn':
                  this.logger.log(`2.1- modelTurn`);

                  const res =
                    response.serverContent.modelTurn.parts[0].inlineData.data;
                  const base64AudioData = this.base64EncodeAudio(res);
                  this.logger.log(
                    `2.1- Handling serverContent... ${base64AudioData}`,
                  );

                  break;
                case 'generationComplete':
                  this.logger.log(`2.2- generationComplete`);
                  break;
                case 'turnComplete':
                  this.logger.log(`2.3- turnComplete`);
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
