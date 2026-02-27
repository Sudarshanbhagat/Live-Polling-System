export interface Poll {
  id: string;
  question: string;
  options: string[];
  duration: number;
  remaining: number;
  isActive: boolean;
}

export interface VoteResult {
  option_index: number;
  count: number;
}

export interface PollHistoryItem {
  id: string;
  question: string;
  options: string[];
  duration: number;
  created_at: string;
  results: VoteResult[];
}

export interface Participant {
  id: string;
  name: string;
}

export interface ChatMessage {
  id: string;
  userName: string;
  text: string;
  role: 'teacher' | 'student';
  timestamp: number;
}
