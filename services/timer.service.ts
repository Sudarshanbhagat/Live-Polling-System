export type TimerCallback = () => void;

export class TimerService {
  private timerInterval: NodeJS.Timeout | null = null;
  private remainingTime: number = 0;
  private onEndCallback: TimerCallback | null = null;

  start(duration: number, onEnd: TimerCallback): void {
    this.stop();

    this.remainingTime = duration;
    this.onEndCallback = onEnd;

    this.timerInterval = setInterval(() => {
      this.remainingTime--;

      if (this.remainingTime <= 0) {
        this.stop();
        this.onEndCallback?.();
      }
    }, 1000);
  }

  stop(): void {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    this.remainingTime = 0;
    this.onEndCallback = null;
  }

  isRunning(): boolean {
    return this.timerInterval !== null;
  }

  getRemaining(): number {
    return this.remainingTime;
  }
}
