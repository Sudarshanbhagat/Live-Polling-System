import { Collection } from 'mongodb';

export interface Poll {
  id: string;
  question: string;
  options: string[];
  duration: number;
  startTime: number;
  isActive: boolean;
  correctOptionIndex?: number | null;
}

export class PollService {
  private pollsCollection: Collection;
  private votesCollection: Collection;

  constructor(pollsCollection: Collection, votesCollection: Collection) {
    this.pollsCollection = pollsCollection;
    this.votesCollection = votesCollection;
  }

  async createPoll(questionText: string, options: string[], duration: number, correctOptionIndex?: number | null): Promise<Poll> {
    const id = Math.random().toString(36).substring(7);
    const startTime = Date.now();

    await this.pollsCollection.insertOne({
      id,
      question: questionText,
      options,
      duration,
      correct_option_index: correctOptionIndex ?? null,
      start_time_ms: startTime,
      is_active: true,
      created_at: new Date(),
    });

    return {
      id,
      question: questionText,
      options,
      duration,
      startTime,
      isActive: true,
      correctOptionIndex,
    };
  }

  async getPollWithRemaining(pollId: string): Promise<(Poll & { remaining: number }) | null> {
    const doc = await this.pollsCollection.findOne({ id: pollId });
    if (!doc) return null;
    const poll = this.deserializePoll(doc);
    const elapsed = Math.floor((Date.now() - poll.startTime) / 1000);
    const remaining = Math.max(0, poll.duration - elapsed);
    return { ...poll, remaining };
  }

  /**
   * Check if poll is still active — enforces expiry server-side.
   * This is the source of truth; client timer is just for UX.
   */
  isPollActive(poll: Poll): boolean {
    if (!poll.isActive) return false;

    const elapsed = Math.floor((Date.now() - poll.startTime) / 1000);
    return elapsed < poll.duration;
  }

  async endPoll(pollId: string): Promise<void> {
    await this.pollsCollection.updateOne({ id: pollId }, { $set: { is_active: false } });
  }

  async getActivePollFromDb(): Promise<Poll | null> {
    // Server startup recovery: check if there's a poll mid-stream that needs to be resumed
    // This ensures a server restart doesn't orphan an in-progress poll
    const doc = await this.pollsCollection.findOne({ is_active: true }, { sort: { created_at: -1 } });
    if (!doc) return null;
    const poll = this.deserializePoll(doc);
    const elapsed = Math.floor((Date.now() - poll.startTime) / 1000);
    // If the poll has already expired, mark it as inactive and return null
    if (elapsed >= poll.duration) {
      await this.endPoll(poll.id);
      return null;
    }
    return poll;
  }

  /**
   * Convert DB row to Poll object
   */
  private deserializePoll(doc: any): Poll {
    return {
      id: doc.id,
      question: doc.question,
      options: doc.options,
      duration: doc.duration,
      startTime: doc.start_time_ms,
      isActive: doc.is_active,
      correctOptionIndex: doc.correct_option_index,
    };
  }

  async validatePollActive(pollId: string): Promise<{ valid: boolean; error?: string; poll?: Poll }> {
    const doc = await this.pollsCollection.findOne({ id: pollId });
    if (!doc) {
      return { valid: false, error: 'Poll not found' };
    }

    const poll = this.deserializePoll(doc);

    const now = Date.now();
    const elapsed = Math.floor((now - poll.startTime) / 1000);
    console.log(`[PollService] Validating poll ${pollId}: now=${now}, startTime=${poll.startTime}, elapsed=${elapsed}s, duration=${poll.duration}s`);

    if (elapsed >= poll.duration) {
      console.log(`[PollService] Poll expired: ${elapsed}s >= ${poll.duration}s`);
      return { valid: false, error: 'This poll has ended' };
    }

    if (!poll.isActive) {
      console.log(`[PollService] Poll marked inactive`);
      return { valid: false, error: 'This poll is no longer active' };
    }

    console.log(`[PollService] Poll is valid`);
    return { valid: true, poll };
  }
}
