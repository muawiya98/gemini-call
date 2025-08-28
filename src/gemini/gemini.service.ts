import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { GeminiRealtimeHandler } from './gemini-realtime.handler';

@Injectable()
export class GeminiService implements OnModuleInit {
  private readonly logger = new Logger(GeminiService.name);
  private handler: GeminiRealtimeHandler;

  async onModuleInit() {
    this.handler = new GeminiRealtimeHandler(
      process.env.GEMINI_API_KEY?? '',
      `You are a helpful assistant. you start talking by saying.
      Use webSearch function call when the user ask you about the weather in syria
      `,
    );
    await this.handler.start();
    this.logger.log('Gemini Realtime started');
  }
}
