import dotenv from 'dotenv';
import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import { MongoClient, Db, Collection } from 'mongodb';
import path from 'path';
import { fileURLToPath } from 'url';
import { PollService } from './services/poll.service.js';
import { VoteService } from './services/vote.service.js';
import { ValidationService } from './services/validation.service.js';
import { TimerService } from './services/timer.service.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// --- Database Setup (MongoDB) ---
const connectionString: string =
  process.env.MONGO_URI || process.env.DATABASE_URL || 'mongodb://localhost:27017/polling';
console.log('[DB] MongoDB:', connectionString);

const mongoClient = new MongoClient(connectionString);
let db: Db;
let pollsCollection: Collection;
let votesCollection: Collection;

// Initialize MongoDB and collections
(async () => {
  try {
    await mongoClient.connect();
    console.log('[DB] Connected to MongoDB');
    db = mongoClient.db('polling');
    
    // Get or create collections
    pollsCollection = db.collection('polls');
    votesCollection = db.collection('votes');
    
    // Create indexes for uniqueness and performance
    await pollsCollection.createIndex({ id: 1 }, { unique: true });
    await votesCollection.createIndex({ poll_id: 1, student_name: 1 }, { unique: true });
    await votesCollection.createIndex({ poll_id: 1 });
    
    console.log('[DB] Collections and indexes initialized');
  } catch (err) {
    console.error('[DB] init failed:', err);
  }
})();

// --- Types ---
interface Poll {
  id: string;
  question: string;
  options: string[];
  duration: number;
  startTime: number;
  isActive: boolean;
  correctOptionIndex?: number | null;
}

interface Participant {
  id: string;
  name: string;
}

interface ChatMessage {
  id: string;
  userName: string;
  text: string;
  role: 'teacher' | 'student';
  timestamp: number;
}

// --- State Management ---
let activePoll: Poll | null = null;
let timerService: TimerService = new TimerService();
let participants: Map<string, Participant> = new Map();
let kickedParticipants: Map<string, number> = new Map();
let chatMessages: ChatMessage[] = [];

// --- Services ---
let pollService: PollService;
let voteService: VoteService;

// Cleanup kicked participants every hour (TTL)
const KICKED_PARTICIPANT_TTL = 24 * 60 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  const toDelete: string[] = [];
  
  for (const [name, timestamp] of kickedParticipants.entries()) {
    if (now - timestamp > KICKED_PARTICIPANT_TTL) {
      toDelete.push(name);
    }
  }
  
  toDelete.forEach(name => kickedParticipants.delete(name));
}, 60 * 60 * 1000); // Check every hour

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: "*", methods: ["GET", "POST"] }
  });

  // quick sanity check of DB connection before doing anything else
  try {
    await mongoClient.db('admin').command({ ping: 1 });
  } catch (dbErr) {
    console.error('[DB] connection failed – verify MONGO_URI:', dbErr);
    process.exit(1);
  }

  // Initialize services (with MongoDB collections)
  pollService = new PollService(pollsCollection, votesCollection);
  voteService = new VoteService(votesCollection);

  // Recover active poll from database (if server restarted)
  // This matters because a poll mid-stream shouldn't just vanish if the server hiccups.
  // Students would lose their work, teacher loses the session.
  try {
    const recoveredPoll = await pollService.getActivePollFromDb();
    if (recoveredPoll && pollService.isPollActive(recoveredPoll)) {
      activePoll = recoveredPoll;
      // Restart timer for recovered poll
      const elapsed = Math.floor((Date.now() - activePoll.startTime) / 1000);
      const remaining = Math.max(0, activePoll.duration - elapsed);
      timerService.start(remaining, () => {
        activePoll!.isActive = false;
        void pollService.endPoll(activePoll!.id).catch(err => console.error('Error ending recovered poll:', err));
        io.emit('poll:ended', activePoll!.id);
        activePoll = null;
      });
      console.log(`Recovered active poll: ${activePoll.id}, ${remaining}s remaining`);
    }
  } catch (err) {
    console.error('Error recovering active poll:', err);
  }
  const PORT = 3000;
  app.use(express.json());

  app.get('/api/active-poll', (req, res) => {
    if (!activePoll) return res.json(null);
    const elapsed = Math.floor((Date.now() - activePoll.startTime) / 1000);
    const remaining = Math.max(0, activePoll.duration - elapsed);
    res.json({ ...activePoll, remaining });
  });

  app.get('/api/poll-history', async (req, res) => {
    try {
      const polls = await pollsCollection.find({}).sort({ created_at: -1 }).toArray();
      const history = await Promise.all(
        polls.map(async (p: any) => {
          const results = await votesCollection
            .aggregate([
              { $match: { poll_id: p.id } },
              { $group: { _id: '$option_index', count: { $sum: 1 } } },
              { $sort: { _id: 1 } },
              { $project: { option_index: '$_id', count: 1, _id: 0 } }
            ])
            .toArray();
          return { ...p, options: p.options, results };
        })
      );
      res.json(history);
    } catch (error) {
      console.error('Error fetching poll history:', error);
      res.status(500).json({ error: 'Failed to fetch poll history' });
    }
  });

  app.get('/api/poll/:pollId/detailed-results', async (req, res) => {
    try {
      const { pollId } = req.params;
      const poll = await pollsCollection.findOne({ id: pollId }) as any;
      if (!poll) {
        return res.status(404).json({ error: 'Poll not found' });
      }

      const studentResults = await voteService.getDetailedResults(pollId, poll.correct_option_index);
      res.json({
        pollId,
        question: poll.question,
        options: poll.options,
        correctOptionIndex: poll.correct_option_index,
        studentResults
      });
    } catch (error) {
      console.error('Error fetching detailed results:', error);
      res.status(500).json({ error: 'Failed to fetch detailed results' });
    }
  });

  // --- Socket.io ---
  io.on('connection', async (socket) => {
    console.log('User connected:', socket.id);

    // Send current participants to the new user
    socket.emit('participants:update', Array.from(participants.values()));

    socket.on('participant:join', (name: string) => {
      try {
        // Validate input
        const validation = ValidationService.validateParticipantJoin(name);
        if (!validation.isValid) {
          socket.emit('error', validation.error);
          return;
        }

        // Check if kicked
        if (kickedParticipants.has(name)) {
          socket.emit('participant:kicked');
          return;
        }

        participants.set(socket.id, { id: socket.id, name });
        io.emit('participants:update', Array.from(participants.values()));
        socket.emit('chat:history', chatMessages);
      } catch (error) {
        console.error('Error in participant:join:', error);
        socket.emit('error', 'Failed to join');
      }
    });

    socket.on('chat:send', (text: string) => {
      try {
        const participant = participants.get(socket.id);
        
        // Validate input
        const validation = ValidationService.validateChatMessage(text);
        if (!validation.isValid) {
          socket.emit('error', validation.error);
          return;
        }
        
        // Role is auto-detected: if participant exists → student, else → teacher
        const msg: ChatMessage = {
          id: Math.random().toString(36).substring(7),
          userName: participant?.name || 'Teacher',
          text,
          role: participant ? 'student' : 'teacher',
          timestamp: Date.now()
        };
        chatMessages.push(msg);
        // Keep chat history size bounded to avoid memory growth
        if (chatMessages.length > 50) chatMessages.shift();
        // Broadcast to all connected users (teacher and student both see same message)
        io.emit('chat:message', msg);
      } catch (error) {
        console.error('Error in chat:send:', error);
        socket.emit('error', 'Failed to send message');
      }
    });

    socket.on('participant:kick', (participantId: string) => {
      try {
        const participant = participants.get(participantId);
        if (participant) {
          kickedParticipants.set(participant.name, Date.now());
          io.to(participantId).emit('participant:kicked');
          participants.delete(participantId);
          io.emit('participants:update', Array.from(participants.values()));
        }
      } catch (error) {
        console.error('Error in participant:kick:', error);
        socket.emit('error', 'Failed to kick participant');
      }
    });

    if (activePoll) {
      try {
        const elapsed = Math.floor((Date.now() - activePoll.startTime) / 1000);
        const remaining = Math.max(0, activePoll.duration - elapsed);
        socket.emit('poll:started', { ...activePoll, remaining });
        const results = await voteService.getResults(activePoll.id);
        socket.emit('poll:results', results);
      } catch (err) {
        console.error('Error sending existing poll results to new connection:', err);
      }
    }

    socket.on('poll:create', async (data: { question: string, options: string[], duration: number, correctOptionIndex?: number | null }) => {
      try {
        // (1) Validate input against schema
        const validation = ValidationService.validatePollCreation(data);
        if (!validation.isValid) {
          socket.emit('error', validation.error);
          return;
        }

        // (2) Stop existing timer and clear state — prevents timer overlap if teacher creates poll while one is running.
        if (timerService.isRunning()) {
          timerService.stop();
        }
        kickedParticipants.clear(); // Clear kicked participants for new poll
        
        // (3) Persist to DB immediately before broadcasting—ensures consistency if server crashes
        activePoll = await pollService.createPoll(
          data.question,
          data.options,
          data.duration,
          data.correctOptionIndex ?? null
        );

        // Broadcast to all clients so everyone sees the same poll at the same time
        io.emit('poll:started', { ...activePoll, remaining: data.duration });

        // (4) Server-based timer is source of truth, not client countdown.
        // If clocks drift, server timer validates all vote attempts.
        timerService.start(data.duration, () => {
          activePoll!.isActive = false;
          void pollService.endPoll(activePoll!.id).catch(err => console.error('Error ending poll on timer:', err));
          io.emit('poll:ended', activePoll!.id);
          activePoll = null;
        });
      } catch (error) {
        console.error('Error in poll:create:', error);
        socket.emit('error', 'Failed to create poll');
      }
    });

    socket.on('poll:vote', async (data: { pollId: string, studentName: string, optionIndex: number }) => {
      try {
        console.log('[VOTE] Received vote request:', { pollId: data.pollId, studentName: data.studentName, optionIndex: data.optionIndex });

        // (1) Validate request shape and data types
        const validation = ValidationService.validateVoteSubmission(data);
        if (!validation.isValid) {
          console.log('[VOTE] Validation failed:', validation.error);
          socket.emit('error', validation.error);
          return;
        }

        // (2) Check poll expiry server-side — don't trust client timer.
        // Clock drift, network lag, or intentional tampering means we must validate on the server.
        const pollValidation = await pollService.validatePollActive(data.pollId);
        if (!pollValidation.valid) {
          console.log('[VOTE] Poll not active:', pollValidation.error);
          socket.emit('error', pollValidation.error);
          return;
        }

        // (3) Duplicate check before DB insert—catches race conditions from rapid clicks.
        // DB constraint will catch us too, but this fails fast without a DB hit.
        if (await voteService.hasAlreadyVoted(data.pollId, data.studentName)) {
          console.log('[VOTE] Student already voted:', data.studentName);
          socket.emit('error', 'You have already voted in this poll');
          return;
        }

        // (4) Persist vote to database
        console.log('[VOTE] Recording vote to database...');
        const recordResult = await voteService.recordVote(data.pollId, data.studentName, data.optionIndex);
        if (!recordResult.success) {
          console.log('[VOTE] Failed to record vote:', recordResult.error);
          socket.emit('error', recordResult.error || 'Failed to record vote');
          return;
        }
        console.log('[VOTE] Vote recorded successfully');

        // (5) Fetch aggregated results and broadcast to all users
        // Real-time update so everyone sees vote counts immediately
        console.log('[VOTE] Fetching aggregated results...');
        const results = await voteService.getResults(data.pollId);
        console.log('[VOTE] Results:', results);
        console.log('[VOTE] Total options with votes:', results.length);
        const totalVotes = results.reduce((sum: number, r: any) => sum + r.count, 0);
        console.log('[VOTE] Total votes:', totalVotes);
        
        io.emit('poll:results', results);
        console.log('[VOTE] Results emitted to all clients');
      } catch (error) {
        console.error('Error in poll:vote:', error);
        socket.emit('error', 'Failed to record vote');
      }
    });

    socket.on('disconnect', () => {
      try {
        if (participants.has(socket.id)) {
          participants.delete(socket.id);
          io.emit('participants:update', Array.from(participants.values()));
        }
      } catch (error) {
        console.error('Error in socket disconnect:', error);
      }
    });

    // Handle socket errors
    socket.on('error', (error) => {
      console.error('Socket error:', error);
    });
  });

  const gracefulShutdown = () => {
    console.log('Shutting down gracefully...');
    if (timerService.isRunning()) {
      timerService.stop();
    }
    io.close();
    httpServer.close(() => {
      console.log('Server closed');
      process.exit(0);
    });
  };

  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);

  // Vite in dev, static in prod
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
