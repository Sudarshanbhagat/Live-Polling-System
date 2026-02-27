import { Collection } from 'mongodb';

export interface VoteResult {
  option_index: number;
  count: number;
}

export class VoteService {
  private votesCollection: Collection;

  constructor(votesCollection: Collection) {
    this.votesCollection = votesCollection;
  }

  async hasAlreadyVoted(pollId: string, studentName: string): Promise<boolean> {
    try {
      // Quick check to avoid duplicate votes — helps prevent race conditions
      const vote = await this.votesCollection.findOne({ poll_id: pollId, student_name: studentName });
      return !!vote;
    } catch (error: any) {
      console.error(`[VoteService] Error checking if voted:`, error.message);
      return false;
    }
  }

  /**
   * Record a vote with duplicate protection via DB unique constraint.
   * Combines application-level checks + DB-level enforcement for defense in depth.
   */
  async recordVote(pollId: string, studentName: string, optionIndex: number): Promise<{ success: boolean; error?: string }> {
    try {
      console.log(`[VoteService] Inserting vote: pollId=${pollId}, studentName=${studentName}, optionIndex=${optionIndex}`);

      // Try to insert — MongoDB unique constraint on (poll_id, student_name) will catch duplicates
      await this.votesCollection.insertOne({
        poll_id: pollId,
        student_name: studentName,
        option_index: optionIndex,
        created_at: new Date(),
      });

      console.log(`[VoteService] Insert successful`);

      // Verify insert succeeded by counting votes from this student in this poll
      // Sanity check to ensure DB consistency
      const count = await this.votesCollection.countDocuments({ poll_id: pollId, student_name: studentName });
      console.log(`[VoteService] Verification - votes from this student in this poll:`, count);

      return { success: true };
    } catch (error: any) {
      console.error(`[VoteService] Error inserting vote:`, error.message);
      // MongoDB duplicate key error is error code 11000
      if (error.code === 11000) {
        return { success: false, error: 'You have already voted' };
      }
      return { success: false, error: 'Failed to record vote' };
    }
  }

  async getResults(pollId: string): Promise<VoteResult[]> {
    try {
      console.log(`[VoteService] Fetching results for pollId=${pollId}`);

      const totalCount = await this.votesCollection.countDocuments({ poll_id: pollId });
      console.log(`[VoteService] Total votes in DB for this poll:`, totalCount);

      // Use aggregation pipeline to group votes by option and count
      // This is efficient even with millions of votes because DB does the grouping
      const results = await this.votesCollection
        .aggregate([
          { $match: { poll_id: pollId } },
          { $group: { _id: '$option_index', count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
          { $project: { option_index: '$_id', count: 1, _id: 0 } }
        ])
        .toArray() as VoteResult[];

      console.log(`[VoteService] Aggregated results:`, JSON.stringify(results));
      console.log(`[VoteService] Number of options with votes:`, results.length);

      return results;
    } catch (error: any) {
      console.error(`[VoteService] Error fetching results:`, error.message);
      return [];
    }
  }

  async getTotalVotes(pollId: string): Promise<number> {
    try {
      const count = await this.votesCollection.countDocuments({ poll_id: pollId });
      return count || 0;
    } catch (error: any) {
      console.error(`[VoteService] Error counting votes:`, error.message);
      return 0;
    }
  }

  async getDetailedResults(pollId: string, correctOptionIndex?: number | null): Promise<Array<{ studentName: string; optionIndex: number; isCorrect: boolean }>> {
    try {
      const votes = await this.votesCollection
        .find({ poll_id: pollId })
        .toArray();

      return votes.map((vote: any) => ({
        studentName: vote.student_name,
        optionIndex: vote.option_index,
        isCorrect: correctOptionIndex !== null && correctOptionIndex !== undefined 
          ? vote.option_index === correctOptionIndex 
          : false
      }));
    } catch (error: any) {
      console.error(`[VoteService] Error fetching detailed results:`, error.message);
      return [];
    }
  }
}
