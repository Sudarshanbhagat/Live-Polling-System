import { useState, useEffect, useRef, type FormEvent } from 'react';
import { Sparkles, Users, Clock, Plus, History, LogOut, CheckCircle2, MessageSquare, Send, X, ChevronDown, Loader2, Check } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useSocket } from './hooks/useSocket';
import { usePollTimer } from './hooks/usePollTimer';
import { Poll, VoteResult, PollHistoryItem, Participant, ChatMessage } from './types';

type View = 'landing' | 'student-onboarding' | 'student-dashboard' | 'teacher-dashboard' | 'kicked';

export default function App() {
  const [view, setView] = useState<View>('landing');
  const [selectedRole, setSelectedRole] = useState<'student' | 'teacher' | null>(null);
  const [studentName, setStudentName] = useState('');
  const [activePoll, setActivePoll] = useState<Poll | null>(null);
  const [results, setResults] = useState<VoteResult[]>([]);
  const [hasVoted, setHasVoted] = useState(false);
  const [history, setHistory] = useState<PollHistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [showChatPopup, setShowChatPopup] = useState(false);
  const [notification, setNotification] = useState<string | null>(null);
  const [showDetailedResults, setShowDetailedResults] = useState(false);
  const [detailedResults, setDetailedResults] = useState<any>(null);

  const { socket, isConnected } = useSocket();
  const timeLeft = usePollTimer(activePoll?.remaining || 0, !!activePoll?.isActive);

  useEffect(() => {
    if (!socket) return;

    socket.on('poll:started', (poll: Poll) => {
      setActivePoll(poll);
      setResults([]);
      if (studentName) {
        const voteKey = `voted_${studentName}_${poll.id}`;
        const hasVotedBefore = localStorage.getItem(voteKey) === 'true';
        setHasVoted(hasVotedBefore);
        const keysToDelete: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key && key.startsWith(`voted_${studentName}_`) && key !== voteKey) {
            keysToDelete.push(key);
          }
        }
        keysToDelete.forEach(key => localStorage.removeItem(key));
      } else {
        setHasVoted(false);
      }
    });

    socket.on('poll:results', (data: VoteResult[]) => {
      console.log('[CLIENT] Received poll:results:', data);
      const totalVotes = data.reduce((sum, r) => sum + r.count, 0);
      console.log('[CLIENT] Total votes calculated:', totalVotes);
      setResults(data);
    });

    socket.on('poll:ended', () => {
      setActivePoll(prev => prev ? { ...prev, isActive: false } : null);
    });

    socket.on('participants:update', (data: Participant[]) => {
      setParticipants(data);
    });

    socket.on('chat:message', (msg: ChatMessage) => {
      setChatMessages(prev => [...prev, msg]);
    });

    socket.on('chat:history', (msgs: ChatMessage[]) => {
      setChatMessages(msgs);
    });

    socket.on('participant:kicked', () => {
      // Only students should be redirected to the kicked page
      setView((prev) => prev === 'teacher-dashboard' ? prev : 'kicked');
    });

    socket.on('error', (errorMessage: string) => {
      setNotification(errorMessage);
      // Auto-clear notification after 5 seconds
      setTimeout(() => setNotification(null), 5000);
    });

    // Recovery on mount: fetch active poll from server even before student joins
    // This ensures students who reload mid-poll see the question immediately without waiting for socket handshake
    fetch('/api/active-poll')
      .then(res => res.json())
      .then(data => {
        if (data) {
          setActivePoll(data);
          console.log('[RECOVERY] Active poll loaded on mount:', data.id);
          
          // If this student has already entered their name, check localStorage to see if they voted
          // This prevents them from voting twice even if they refresh the page
          if (studentName) {
            const voteKey = `voted_${studentName}_${data.id}`;
            const hasVotedBefore = localStorage.getItem(voteKey);
            if (hasVotedBefore === 'true') setHasVoted(true);
          }
        }
      })
      .catch(err => console.error('[RECOVERY] Error fetching active poll:', err));

    return () => {
      socket.off('poll:started');
      socket.off('poll:results');
      socket.off('poll:ended');
      socket.off('participants:update');
      socket.off('chat:message');
      socket.off('chat:history');
      socket.off('participant:kicked');
      socket.off('error');
    };
  }, [socket]);

  const handleCreatePoll = (question: string, options: string[], duration: number, correctOptionIndex: number | null) => {
    socket?.emit('poll:create', { question, options, duration, correctOptionIndex });
  };

  const handleVote = (optionIndex: number) => {
    if (!activePoll || hasVoted) {
      console.log('[CLIENT] Vote blocked:', { activePollExists: !!activePoll, hasVoted });
      return;
    }
    console.log('[CLIENT] Submitting vote:', { pollId: activePoll.id, studentName, optionIndex });
    socket?.emit('poll:vote', {
      pollId: activePoll.id,
      studentName,
      optionIndex
    });
    setHasVoted(true);
    // Store in localStorage keyed by student name so if user refreshes, they stay blocked from voting again.
    // This is client-side only; the server enforces the real duplicate protection.
    const voteKey = `voted_${studentName}_${activePoll.id}`;
    localStorage.setItem(voteKey, 'true');
  };

  const handleJoin = () => {
    if (!studentName.trim()) return;
    socket?.emit('participant:join', studentName);
    setView('student-dashboard');
  };

  const handleSendMessage = (text: string) => {
    socket?.emit('chat:send', text);
  };

  const handleKickParticipant = (id: string) => {
    const participant = participants.find(p => p.id === id);
    if (participant) {
      socket?.emit('participant:kick', id);
      setNotification(`${participant.name} has been kicked out`);
      setTimeout(() => setNotification(null), 3000);
    }
  };

  const fetchHistory = async () => {
    const res = await fetch('/api/poll-history');
    const data = await res.json();
    setHistory(data);
    setShowHistory(true);
  };

  const fetchDetailedResults = async (pollId: string) => {
    try {
      const res = await fetch(`/api/poll/${pollId}/detailed-results`);
      if (!res.ok) throw new Error('Failed to fetch detailed results');
      const data = await res.json();
      setDetailedResults(data);
      setShowDetailedResults(true);
    } catch (err) {
      console.error('Error fetching detailed results:', err);
      setNotification('Failed to load detailed results');
      setTimeout(() => setNotification(null), 3000);
    }
  };

  if (view === 'landing') {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-4 font-sans text-center">
        <div className="mb-12">
          <div className="inline-flex items-center gap-2 bg-[#7765DA] text-white px-4 py-1.5 rounded-full text-xs font-bold tracking-wide shadow-sm">
            <Sparkles size={14} fill="currentColor" />
            <span>Intervue Poll</span>
          </div>
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-4xl w-full"
        >
          <div className="mb-12">
            <h1 className="text-4xl md:text-5xl font-medium text-brand-dark mb-4 leading-tight">
              Welcome to the <span className="font-bold">Live Polling System</span>
            </h1>
            <p className="text-gray-400 max-w-2xl mx-auto leading-relaxed text-lg">
              Please select the role that best describes you to begin using the live polling system
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 max-w-3xl mx-auto mb-12">
            <button
              onClick={() => setSelectedRole('student')}
              className={`text-center p-8 rounded-2xl border-2 transition-all duration-300 ${
                selectedRole === 'student' 
                ? 'border-[#7765DA] bg-white shadow-lg' 
                : 'border-gray-100 bg-white hover:border-gray-200'
              }`}
            >
              <h3 className="text-2xl font-bold text-brand-dark mb-2">I'm a Student</h3>
            </button>

            <button
              onClick={() => setSelectedRole('teacher')}
              className={`text-center p-8 rounded-2xl border-2 transition-all duration-300 ${
                selectedRole === 'teacher' 
                ? 'border-[#7765DA] bg-white shadow-lg' 
                : 'border-gray-100 bg-white hover:border-gray-200'
              }`}
            >
              <h3 className="text-2xl font-bold text-brand-dark mb-2">I'm a Teacher</h3>
              <p className="text-gray-400 text-sm leading-relaxed">
                Submit answers and view live poll results in real-time.
              </p>
            </button>
          </div>

          <div className="flex justify-center">
            <button
              disabled={!selectedRole}
              onClick={() => {
                if (selectedRole === 'student') setView('student-onboarding');
                else if (selectedRole === 'teacher') setView('teacher-dashboard');
              }}
              className="px-16 py-4 bg-[#6366F1] text-white font-bold rounded-full shadow-xl hover:bg-[#4F46E5] transition-all disabled:opacity-50 disabled:cursor-not-allowed text-lg"
            >
              Continue
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  if (view === 'kicked') {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-4 font-sans text-center">
        <div className="mb-8">
          <div className="inline-flex items-center gap-2 bg-brand-primary text-white px-4 py-1.5 rounded-full text-xs font-bold tracking-wide shadow-sm">
            <Sparkles size={14} fill="currentColor" />
            <span>Intervue Poll</span>
          </div>
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-2xl"
        >
          <h2 className="text-4xl md:text-5xl font-bold text-brand-dark mb-4">
            You've been Kicked out !
          </h2>
          <p className="text-brand-medium text-lg md:text-xl max-w-lg mx-auto leading-relaxed">
            Looks like the teacher had removed you from the poll system .Please <br /> Try again sometime.
          </p>
        </motion.div>
      </div>
    );
  }

  if (view === 'student-onboarding') {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-4 font-sans text-center">
        <div className="mb-12">
          <div className="inline-flex items-center gap-2 bg-[#7765DA] text-white px-4 py-1.5 rounded-full text-xs font-bold tracking-wide shadow-sm">
            <Sparkles size={14} fill="currentColor" />
            <span>Intervue Poll</span>
          </div>
        </div>

        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-2xl"
        >
          <h2 className="text-4xl font-bold text-brand-dark mb-4">Let's Get Started</h2>
          <p className="text-gray-400 mb-12 text-lg max-w-xl mx-auto leading-relaxed">
            If you're a student, you'll be able to <span className="text-brand-dark font-bold">submit your answers</span>, participate in live polls, and see how your responses compare with your classmates
          </p>
          
          <div className="max-w-md mx-auto space-y-8">
            <div className="text-left">
              <label className="block text-sm font-bold text-brand-dark mb-3 ml-1">Enter your Name</label>
              <input 
                type="text" 
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                className="w-full p-5 bg-[#F3F4F6] border-none rounded-lg focus:ring-2 focus:ring-[#7765DA] outline-none font-medium text-lg transition-all"
                placeholder="Enter your name..."
              />
            </div>
            
            <div className="flex justify-center">
              <button 
                disabled={!studentName.trim()}
                onClick={handleJoin}
                className="px-16 py-4 bg-[#6366F1] text-white font-bold rounded-full shadow-xl disabled:opacity-50 hover:bg-[#4F46E5] transition-all text-lg"
              >
                Continue
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    );
  }

  if (view === 'teacher-dashboard') {
    // Teacher gets create/manage polls UI; students get vote UI.
    // Completely different UX since their roles don't overlap.
    if (showHistory) {
      return (
        <HistoryView 
          history={history} 
          onBack={() => setShowHistory(false)} 
        />
      );
    }
    return (
      <>
        <TeacherDashboard 
          activePoll={activePoll} 
          results={results} 
          timeLeft={timeLeft}
          onCreatePoll={handleCreatePoll}
          onViewHistory={fetchHistory}
          onViewDetailedResults={fetchDetailedResults}
          history={history}
          showHistory={showHistory}
          onCloseHistory={() => setShowHistory(false)}
          onBack={() => setView('landing')}
          detailedResults={detailedResults}
          showDetailedResults={showDetailedResults}
          onCloseDetailedResults={() => setShowDetailedResults(false)}
        />
        <ChatPopup 
          messages={chatMessages} 
          participants={participants} 
          onSendMessage={handleSendMessage}
          onKick={handleKickParticipant}
          isTeacher={true}
        />
        <AnimatePresence>
          {notification && (
            <motion.div
              initial={{ opacity: 0, y: 50, x: '-50%' }}
              animate={{ opacity: 1, y: 0, x: '-50%' }}
              exit={{ opacity: 0, y: 50, x: '-50%' }}
              className="fixed bottom-10 left-1/2 bg-brand-dark text-white px-8 py-4 rounded-2xl font-black shadow-2xl z-50 flex items-center gap-3"
            >
              <div className="w-2 h-2 bg-red-500 rounded-full animate-pulse" />
              {notification}
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  return (
    <>
      <StudentDashboard 
        activePoll={activePoll} 
        results={results} 
        timeLeft={timeLeft}
        hasVoted={hasVoted}
        onVote={handleVote}
        studentName={studentName}
        onBack={() => setView('landing')}
      />
      <ChatPopup 
        messages={chatMessages} 
        participants={participants} 
        onSendMessage={handleSendMessage}
        isTeacher={false}
      />
    </>
  );
}

function TeacherDashboard({ activePoll, results, timeLeft, onCreatePoll, onViewHistory, onViewDetailedResults, history, showHistory, onCloseHistory, onBack, detailedResults, showDetailedResults, onCloseDetailedResults }: any) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [duration, setDuration] = useState(60);
  const [correctOptionIndex, setCorrectOptionIndex] = useState<number | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const totalVotes = results.reduce((acc: number, r: any) => acc + r.count, 0);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  return (
    <div className="min-h-screen bg-white p-4 md:p-8 font-sans relative">
      <div className="max-w-5xl mx-auto">
        {/* Header */}
        <div className="flex justify-end mb-12">
          <button 
            onClick={onViewHistory} 
            className="flex items-center gap-3 px-8 py-3 bg-[#8B6FE0] text-white font-bold rounded-full shadow-lg hover:bg-[#7758D6] transition-all"
          >
            <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center">
              <div className="w-3 h-3 rounded-full bg-white" />
            </div>
            View Poll history
          </button>
        </div>

        <div className="mb-12">
          <div className="flex items-center gap-6 mb-8">
            <h2 className="text-3xl font-bold text-brand-dark">Question</h2>
            {activePoll && (
              <div className="flex items-center gap-2 text-[#FF4D4D] font-bold text-2xl">
                <Clock size={24} strokeWidth={3} />
                <span>{formatTime(timeLeft)}</span>
              </div>
            )}
          </div>
          
          {activePoll ? (
            <div className="relative">
              <div className="bg-white rounded-2xl shadow-[0_8px_30px_rgb(0,0,0,0.08)] overflow-hidden border border-[#7765DA]/20">
                {/* Question Header */}
                <div className="bg-[#555555] p-6">
                  <h3 className="text-white text-xl font-medium">
                    {activePoll.question}
                  </h3>
                </div>

                {/* Options */}
                <div className="p-8 space-y-4">
                  {activePoll.options.map((opt: string, i: number) => {
                    const voteCount = results.find((r: VoteResult) => r.option_index === i)?.count || 0;
                    const percentage = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
                    const safePercentage = isNaN(percentage) ? 0 : percentage;
                    const isCorrect = activePoll.correctOptionIndex === i;
                    
                    return (
                      <div key={i} className={`relative flex items-center h-16 rounded-xl overflow-hidden border transition-all bg-[#F8F8F8] border-[#E0E0E0]`}>
                        {/* Progress Bar Background */}
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${safePercentage}%` }}
                          className={`absolute inset-0 bg-[#6E5ED2]`}
                        />
                        
                        {/* Content Layer */}
                        <div className="relative z-10 flex items-center w-full h-full">
                          {/* Number Box */}
                          <div className="w-14 h-full flex items-center justify-center shrink-0">
                            <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm shadow-sm bg-white text-[#6E5ED2]`}>
                              {i + 1}
                            </div>
                          </div>
                          
                          {/* Option Text and Percentage */}
                          <div className="flex-1 flex justify-between items-center px-4">
                            <div className="flex items-center gap-2">
                              <span className={`text-lg font-medium transition-colors duration-300 ${safePercentage > 30 ? 'text-white' : 'text-brand-dark'}`}>
                                {opt}
                              </span>
                              {isCorrect && (
                                <div className="bg-white rounded-full p-0.5 shadow-sm">
                                  <Check size={12} className="text-[#6E5ED2]" strokeWidth={4} />
                                </div>
                              )}
                            </div>
                            <span className={`text-xl font-bold transition-colors duration-300 ${safePercentage > 80 ? 'text-white' : 'text-brand-dark'}`}>
                              {safePercentage}%
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Ask New Question Button & View Results */}
              <div className="flex justify-end gap-4 mt-8">
                {!activePoll.isActive && (
                  <button 
                    onClick={() => onViewDetailedResults(activePoll.id)}
                    className="flex items-center gap-2 px-8 py-4 bg-green-600 text-white font-bold rounded-full shadow-xl hover:bg-green-700 transition-all"
                  >
                    <CheckCircle2 size={20} />
                    View Detailed Results
                  </button>
                )}
                <button 
                  onClick={() => setShowCreateModal(true)}
                  disabled={activePoll.isActive && timeLeft > 0}
                  className={`flex items-center gap-2 px-8 py-4 font-bold rounded-full shadow-xl transition-all ${
                    activePoll.isActive && timeLeft > 0 
                    ? 'bg-gray-300 text-gray-500 cursor-not-allowed shadow-none' 
                    : 'bg-[#7765DA] text-white hover:bg-[#6351C7]'
                  }`}
                >
                  <Plus size={20} />
                  {activePoll.isActive && timeLeft > 0 ? 'Wait for poll to end' : 'Ask a new question'}
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl shadow-xl p-20 text-center border border-dashed border-gray-200">
              <Sparkles size={64} className="mx-auto mb-6 text-brand-primary opacity-20" />
              <h3 className="text-2xl font-bold text-brand-dark mb-4">No active poll</h3>
              <button 
                onClick={() => setShowCreateModal(true)}
                className="px-8 py-4 bg-[#7765DA] text-white font-bold rounded-full shadow-xl hover:bg-[#6351C7] transition-all"
              >
                Create your first poll
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Create Poll Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <div className="fixed inset-0 z-[100] flex items-start justify-center bg-white overflow-y-auto pt-8">
            <motion.div 
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 20 }}
              className="w-full max-w-4xl p-8 md:p-12 flex flex-col"
            >
              {/* Header */}
              <div className="flex flex-col items-start mb-12">
                <div className="mb-6">
                  <div className="inline-flex items-center gap-2 bg-[#7765DA] text-white px-4 py-1.5 rounded-full text-xs font-bold tracking-wide shadow-sm">
                    <Sparkles size={14} fill="currentColor" />
                    <span>Intervue Poll</span>
                  </div>
                </div>
                <h2 className="text-4xl font-bold text-brand-dark mb-4">Let's Get Started</h2>
                <p className="text-gray-400 text-left max-w-xl leading-relaxed">
                  you'll have the ability to create and manage polls, ask questions, and monitor your students' responses in real-time.
                </p>
              </div>

              <div className="space-y-10 flex-1">
                {/* Question Section */}
                <div className="space-y-4">
                  <div className="flex justify-between items-center">
                    <label className="text-lg font-bold text-brand-dark">Enter your question</label>
                    <div className="relative">
                      <select 
                        value={duration}
                        onChange={(e) => setDuration(parseInt(e.target.value))}
                        className="appearance-none bg-[#F3F4F6] px-6 py-2 pr-10 rounded-lg font-medium text-brand-dark outline-none cursor-pointer"
                      >
                        <option value={30}>30 seconds</option>
                        <option value={60}>60 seconds</option>
                        <option value={90}>90 seconds</option>
                        <option value={120}>120 seconds</option>
                      </select>
                      <ChevronDown size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-brand-dark pointer-events-none" />
                    </div>
                  </div>
                  <div className="relative">
                    <textarea 
                      value={question}
                      onChange={(e) => setQuestion(e.target.value.slice(0, 100))}
                      className="w-full p-6 bg-[#F3F4F6] border-none rounded-lg h-40 resize-none focus:ring-2 focus:ring-[#7765DA] outline-none font-medium text-lg"
                      placeholder="Enter your question here..."
                    />
                    <div className="absolute bottom-4 right-4 text-sm font-medium text-gray-400">
                      {question.length}/100
                    </div>
                  </div>
                </div>

                {/* Options Section */}
                <div className="space-y-6">
                  <div className="flex justify-between items-center">
                    <label className="text-lg font-bold text-brand-dark">Edit Options</label>
                    <label className="text-lg font-bold text-brand-dark mr-24">Is it Correct?</label>
                  </div>
                  
                  <div className="space-y-4">
                    {options.map((opt, i) => (
                      <div key={i} className="flex items-center gap-8">
                        <div className="flex-1 flex items-center gap-4">
                          <div className="w-8 h-8 rounded-full bg-[#7765DA] text-white flex items-center justify-center text-xs font-bold shrink-0">
                            {i + 1}
                          </div>
                          <input 
                            value={opt}
                            onChange={(e) => {
                              const newOpts = [...options];
                              newOpts[i] = e.target.value;
                              setOptions(newOpts);
                            }}
                            className="flex-1 p-4 bg-[#F3F4F6] border-none rounded-lg focus:ring-2 focus:ring-[#7765DA] outline-none font-medium"
                            placeholder={`Option ${i + 1}`}
                          />
                        </div>
                        
                        <div className="flex items-center gap-6 w-48">
                          <label className="flex items-center gap-2 cursor-pointer group">
                            <div className="relative flex items-center justify-center">
                              <input 
                                type="radio" 
                                name={`correct-${i}`} 
                                className="sr-only" 
                                checked={correctOptionIndex === i}
                                onChange={() => setCorrectOptionIndex(i)}
                              />
                              <div className={`w-5 h-5 rounded-full border-2 transition-colors ${correctOptionIndex === i ? 'border-[#7765DA]' : 'border-gray-300 group-hover:border-[#7765DA]'}`} />
                              <div className={`absolute w-3 h-3 rounded-full bg-[#7765DA] transition-transform ${correctOptionIndex === i ? 'scale-100' : 'scale-0'}`} />
                            </div>
                            <span className="font-bold text-brand-dark">Yes</span>
                          </label>
                          <label className="flex items-center gap-2 cursor-pointer group">
                            <div className="relative flex items-center justify-center">
                              <input 
                                type="radio" 
                                name={`correct-${i}`} 
                                className="sr-only" 
                                checked={correctOptionIndex !== i}
                                onChange={() => {
                                  if (correctOptionIndex === i) setCorrectOptionIndex(null);
                                }}
                              />
                              <div className={`w-5 h-5 rounded-full border-2 transition-colors ${correctOptionIndex !== i ? 'border-[#7765DA]' : 'border-gray-300 group-hover:border-[#7765DA]'}`} />
                              <div className={`absolute w-3 h-3 rounded-full bg-[#7765DA] transition-transform ${correctOptionIndex !== i ? 'scale-100' : 'scale-0'}`} />
                            </div>
                            <span className="font-bold text-brand-dark">No</span>
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>

                  <button 
                    onClick={() => setOptions([...options, ''])}
                    className="px-6 py-2 border-2 border-[#7765DA]/30 text-[#7765DA] font-bold rounded-xl hover:bg-[#7765DA]/5 transition-all text-sm"
                  >
                    + Add More option
                  </button>
                </div>
              </div>

              {/* Footer */}
              <div className="mt-12 pt-8 border-t border-gray-100 flex justify-between items-center">
                <button 
                  onClick={() => setShowCreateModal(false)}
                  className="text-gray-400 font-bold hover:text-brand-dark transition-colors"
                >
                  Cancel
                </button>
                <button 
                  disabled={!question || options.some(o => !o) || (activePoll?.isActive && timeLeft > 0)}
                  onClick={() => {
                    onCreatePoll(question, options, duration, correctOptionIndex);
                    setQuestion('');
                    setOptions(['', '']);
                    setCorrectOptionIndex(null);
                    setShowCreateModal(false);
                  }}
                  className="px-12 py-4 bg-[#6366F1] text-white font-bold rounded-full shadow-xl hover:bg-[#4F46E5] transition-all disabled:opacity-50 text-lg"
                >
                  {activePoll?.isActive && timeLeft > 0 ? 'Poll in Progress' : 'Ask Question'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Detailed Results Modal */}
      <AnimatePresence>
        {showDetailedResults && detailedResults && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4 overflow-y-auto">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl p-8 my-8"
            >
              {/* Header */}
              <div className="flex justify-between items-start mb-8">
                <div>
                  <h2 className="text-2xl font-bold text-brand-dark mb-2">Results</h2>
                  <p className="text-gray-400 font-medium">{detailedResults.question}</p>
                </div>
                <button
                  onClick={onCloseDetailedResults}
                  className="p-2 hover:bg-gray-100 rounded-full transition-colors"
                >
                  <X size={20} className="text-gray-500" />
                </button>
              </div>

              {/* Correct Answer Indicator */}
              <div className="mb-6 p-4 bg-green-50 border border-green-200 rounded-xl">
                <p className="text-sm text-green-700 font-medium">
                  <span className="font-bold">Correct Answer:</span> {detailedResults.options[detailedResults.correctOptionIndex] || 'Not set'}
                </p>
              </div>

              {/* Student Results List */}
              <div className="space-y-3 max-h-96 overflow-y-auto">
                {detailedResults.studentResults && detailedResults.studentResults.length > 0 ? (
                  detailedResults.studentResults.map((result: any, idx: number) => {
                    const isCorrect = result.isCorrect;
                    return (
                      <motion.div
                        key={idx}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.05 }}
                        className={`p-4 rounded-lg border-2 flex justify-between items-center ${
                          isCorrect 
                            ? 'bg-green-50 border-green-200' 
                            : 'bg-red-50 border-red-200'
                        }`}
                      >
                        <div className="flex items-center gap-4 flex-1">
                          <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${
                            isCorrect 
                              ? 'bg-green-500 text-white' 
                              : 'bg-red-500 text-white'
                          }`}>
                            {isCorrect ? <Check size={18} strokeWidth={3} /> : <X size={18} strokeWidth={3} />}
                          </div>
                          <div className="flex-1">
                            <p className="font-bold text-brand-dark">{result.studentName}</p>
                            <p className="text-sm text-gray-600">
                              Selected: <span className="font-medium">{detailedResults.options[result.optionIndex] || 'Unknown'}</span>
                            </p>
                          </div>
                        </div>
                        <span className={`text-xs font-bold px-3 py-1 rounded-full ${
                          isCorrect 
                            ? 'bg-green-200 text-green-700' 
                            : 'bg-red-200 text-red-700'
                        }`}>
                          {isCorrect ? 'Correct' : 'Incorrect'}
                        </span>
                      </motion.div>
                    );
                  })
                ) : (
                  <div className="text-center py-12">
                    <p className="text-gray-400">No student responses yet</p>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="mt-8 pt-6 border-t border-gray-100 flex justify-end">
                <button 
                  onClick={onCloseDetailedResults}
                  className="px-8 py-3 bg-gray-100 text-brand-dark font-bold rounded-full hover:bg-gray-200 transition-all"
                >
                  Close
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function HistoryView({ history, onBack }: any) {
  return (
    <div className="min-h-screen bg-white p-4 md:p-8 font-sans">
      <div className="max-w-4xl mx-auto">
        <div className="flex justify-between items-center mb-12">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 bg-brand-dark text-white rounded-2xl flex items-center justify-center font-bold text-xl shadow-lg">
              <History size={24} />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-brand-dark leading-tight">Poll History</h1>
              <p className="text-sm text-brand-medium font-medium uppercase tracking-wider">Review your past sessions</p>
            </div>
          </div>
          <button onClick={onBack} className="flex items-center gap-2 px-6 py-3 bg-gray-50 text-brand-dark font-bold rounded-2xl hover:bg-gray-100 transition-colors">
            Back to Dashboard
          </button>
        </div>

        <div className="space-y-6">
          {history.map((poll: any) => (
            <motion.div 
              key={poll.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="bg-white p-8 rounded-3xl shadow-sm border border-gray-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-6"
            >
              <div className="flex-1">
                <div className="flex items-center gap-3 mb-3">
                  <span className="text-[10px] font-bold text-brand-medium uppercase tracking-widest bg-gray-50 px-3 py-1 rounded-full">
                    Poll ID: {poll.id}
                  </span>
                  <span className="text-xs text-brand-medium font-medium">
                    {new Date(poll.created_at).toLocaleDateString()} • {new Date(poll.created_at).toLocaleTimeString()}
                  </span>
                </div>
                <h3 className="text-xl font-bold text-brand-dark leading-tight">{poll.question}</h3>
              </div>
              <div className="flex items-center gap-6 shrink-0">
                <div className="text-right">
                  <p className="text-2xl font-bold text-brand-dark">{poll.total_votes || 0}</p>
                  <p className="text-[10px] font-bold text-brand-medium uppercase tracking-widest">Responses</p>
                </div>
                <button className="px-6 py-3 bg-gray-50 text-brand-dark font-bold text-sm rounded-2xl hover:bg-[#7765DA] hover:text-white transition-all">
                  View Results
                </button>
              </div>
            </motion.div>
          ))}
          {history.length === 0 && (
            <div className="bg-white p-20 rounded-[40px] text-center border-2 border-dashed border-gray-100">
              <History size={64} className="mx-auto mb-6 opacity-10" />
              <h2 className="text-2xl font-bold text-brand-dark mb-2">No history found</h2>
              <p className="text-brand-medium font-medium">Your completed polls will appear here.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StudentDashboard({ activePoll, results, timeLeft, hasVoted, onVote, studentName, onBack }: any) {
  const totalVotes = results.reduce((acc: number, r: any) => acc + r.count, 0);

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  if (!activePoll) {
    return (
      <div className="min-h-screen bg-white flex flex-col items-center justify-center p-4 font-sans text-center">
        <div className="mb-12">
          <div className="inline-flex items-center gap-2 bg-[#7765DA] text-white px-4 py-1.5 rounded-full text-xs font-bold tracking-wide shadow-sm">
            <Sparkles size={14} fill="currentColor" />
            <span>Intervue Poll</span>
          </div>
        </div>

        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="flex flex-col items-center"
        >
          <div className="mb-8">
            <div className="w-16 h-16 border-4 border-[#7765DA] border-t-transparent rounded-full animate-spin" />
          </div>
          <h2 className="text-3xl md:text-4xl font-bold text-brand-dark max-w-2xl leading-tight">
            Wait for the teacher to ask questions..
          </h2>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white p-4 md:p-8 font-sans">
      <div className="max-w-4xl mx-auto">
        {/* Header with Timer */}
        <div className="flex items-center gap-6 mb-8 mt-4">
          <h2 className="text-3xl font-bold text-brand-dark">Question 1</h2>
          <div className="flex items-center gap-2 text-[#FF4D4D] font-bold text-2xl">
            <Clock size={24} strokeWidth={3} />
            <span>{formatTime(timeLeft)}</span>
          </div>
        </div>

        <motion.div 
          key={activePoll.id}
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-2xl shadow-[0_8px_30px_rgb(0,0,0,0.08)] overflow-hidden border border-[#7765DA]/20 mb-12"
        >
          {/* Question Header */}
          <div className="bg-[#555555] p-6">
            <h3 className="text-white text-xl font-medium">
              {activePoll.question}
            </h3>
          </div>

          <div className="p-8">
            {!hasVoted && activePoll.isActive ? (
              <div className="space-y-4">
                {activePoll.options.map((opt: string, i: number) => (
                  <button 
                    key={i}
                    onClick={() => onVote(i)}
                    className="w-full p-6 text-left border-2 border-brand-offwhite rounded-3xl hover:border-brand-primary hover:bg-brand-offwhite transition-all group flex items-center gap-6"
                  >
                    <div className="w-10 h-10 rounded-full border-2 border-brand-offwhite flex items-center justify-center font-black text-brand-medium group-hover:bg-brand-primary group-hover:text-white group-hover:border-brand-primary transition-all">
                      {i + 1}
                    </div>
                    <span className="text-xl font-bold text-brand-dark">{opt}</span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-8">
                <div className="flex items-center gap-3 text-green-600 bg-green-50 p-4 rounded-2xl font-black justify-center">
                  <CheckCircle2 size={24} strokeWidth={3} /> 
                  <span className="text-lg">{hasVoted ? 'VOTE SUBMITTED SUCCESSFULLY!' : 'POLL HAS ENDED'}</span>
                </div>
                
                <div className="space-y-4">
                  {activePoll.options.map((opt: string, i: number) => {
                    const voteCount = results.find((r: any) => r.option_index === i)?.count || 0;
                    const percentage = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
                    const safePercentage = isNaN(percentage) ? 0 : percentage;
                    const isCorrect = activePoll.correctOptionIndex === i;

                    return (
                      <div key={i} className="relative flex items-center h-16 rounded-xl overflow-hidden border bg-[#F8F8F8] border-[#E0E0E0] transition-all">
                        <motion.div 
                          initial={{ width: 0 }}
                          animate={{ width: `${safePercentage}%` }}
                          className="absolute inset-0 bg-[#6E5ED2]"
                        />
                        <div className="relative z-10 flex items-center w-full h-full">
                          <div className="w-14 h-full flex items-center justify-center shrink-0">
                            <div className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm shadow-sm bg-white text-[#6E5ED2]">
                              {i + 1}
                            </div>
                          </div>
                          <div className="flex-1 flex justify-between items-center px-4">
                            <span className={`text-lg font-medium transition-colors duration-300 ${safePercentage > 30 ? 'text-white' : 'text-brand-dark'}`}>
                              {opt}
                            </span>
                            <span className={`text-xl font-bold transition-colors duration-300 ${safePercentage > 80 ? 'text-white' : 'text-brand-dark'}`}>
                              {safePercentage}%
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
                
                <div className="pt-6 border-t border-brand-offwhite flex justify-between items-center text-brand-medium font-bold">
                  <span>Total Responses</span>
                  <span className="text-brand-dark font-black text-xl">{totalVotes}</span>
                </div>
              </div>
            )}
          </div>
        </motion.div>

        {/* Waiting Message */}
        <div className="text-center">
          <h3 className="text-2xl font-bold text-brand-dark">
            Wait for the teacher to ask a new question..
          </h3>
        </div>
      </div>
    </div>
  );
}

function ChatPopup({ messages, participants, onSendMessage, onKick, isTeacher }: any) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'chat' | 'participants'>('chat');
  const [message, setMessage] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isOpen, activeTab]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    onSendMessage(message);
    setMessage('');
  };

  return (
    <div className="fixed bottom-8 right-8 z-40 flex flex-col items-end">
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            className="bg-white rounded-[32px] shadow-2xl border border-gray-100 w-80 md:w-[400px] h-[550px] mb-6 overflow-hidden flex flex-col"
          >
            <div className="p-6 border-b border-gray-100 bg-white">
              <div className="flex items-center justify-between mb-6">
                <h3 className="text-xl font-bold text-brand-dark">Live Interaction</h3>
                <button onClick={() => setIsOpen(false)} className="w-8 h-8 flex items-center justify-center text-brand-medium hover:text-brand-dark transition-colors">
                  <X size={20} strokeWidth={2} />
                </button>
              </div>
              <div className="flex gap-2 bg-gray-50 p-1 rounded-2xl">
                <button 
                  onClick={() => setActiveTab('chat')}
                  className={`flex-1 py-2 rounded-xl text-sm font-bold transition-all ${
                    activeTab === 'chat' ? 'bg-[#7765DA] text-white shadow-md' : 'text-brand-medium hover:bg-gray-100'
                  }`}
                >
                  Chat
                </button>
                <button 
                  onClick={() => setActiveTab('participants')}
                  className={`flex-1 py-2 rounded-xl text-sm font-bold transition-all ${
                    activeTab === 'participants' ? 'bg-[#7765DA] text-white shadow-md' : 'text-brand-medium hover:bg-gray-100'
                  }`}
                >
                  Participants ({participants.length})
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 bg-white" ref={scrollRef}>
              {activeTab === 'chat' ? (
                <div className="space-y-6">
                  {messages.map((msg: ChatMessage, i: number) => (
                    <div key={i} className={`flex flex-col ${msg.role === 'teacher' ? 'items-end' : 'items-start'}`}>
                      <div className="flex items-center gap-2 mb-1 px-1">
                        <span className="text-[10px] font-black text-brand-dark uppercase tracking-wider">
                          {msg.userName}
                        </span>
                        {msg.role === 'teacher' && (
                          <span className="text-[8px] font-black text-white bg-[#7765DA] px-2 py-0.5 rounded-full uppercase tracking-widest">
                            Teacher
                          </span>
                        )}
                        <span className="text-[10px] text-brand-medium font-bold">
                          {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <div className={`max-w-[90%] p-4 rounded-3xl text-sm font-medium shadow-sm ${
                        msg.role === 'teacher' 
                          ? 'bg-brand-primary text-white rounded-tr-none' 
                          : 'bg-brand-offwhite text-brand-dark rounded-tl-none'
                      }`}>
                        {msg.text}
                      </div>
                    </div>
                  ))}
                  {messages.length === 0 && (
                    <div className="h-full flex flex-col items-center justify-center text-brand-medium mt-20">
                      <MessageSquare size={48} className="mb-4 opacity-10" />
                      <p className="font-bold">No messages yet</p>
                      <p className="text-xs">Start the conversation!</p>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  {participants.map((p: Participant) => (
                    <div key={p.id} className="flex items-center justify-between p-4 bg-brand-offwhite rounded-2xl group transition-all hover:shadow-md">
                      <div className="flex items-center gap-4">
                        <div className="w-10 h-10 bg-white text-brand-primary rounded-xl flex items-center justify-center font-black text-sm shadow-sm">
                          {p.name.charAt(0).toUpperCase()}
                        </div>
                        <span className="text-sm font-black text-brand-dark">{p.name}</span>
                      </div>
                      {isTeacher && (
                        <button 
                          onClick={() => onKick(p.id)}
                          className="text-red-500 text-xs font-black uppercase tracking-widest hover:underline transition-all"
                        >
                          Kick out
                        </button>
                      )}
                    </div>
                  ))}
                  {participants.length === 0 && (
                    <div className="h-full flex flex-col items-center justify-center text-brand-medium mt-20">
                      <Users size={48} className="mb-4 opacity-10" />
                      <p className="font-bold">No participants yet</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {activeTab === 'chat' && (
              <form onSubmit={handleSubmit} className="p-6 bg-white border-t border-gray-100 flex gap-3">
                <input 
                  type="text"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Type a message..."
                  className="flex-1 bg-gray-50 border-none rounded-2xl px-5 py-3 text-sm font-medium focus:ring-2 focus:ring-[#7765DA] outline-none"
                />
                <button 
                  type="submit"
                  disabled={!message.trim()}
                  className="bg-[#7765DA] text-white p-3 rounded-2xl shadow-lg disabled:opacity-50 hover:bg-[#6351C7] transition-colors"
                >
                  <Send size={20} strokeWidth={2} />
                </button>
              </form>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setIsOpen(!isOpen)}
        className="bg-[#5767D0] text-white w-16 h-16 rounded-full shadow-2xl flex items-center justify-center relative hover:bg-[#4F0DCE] transition-colors"
      >
        <MessageSquare size={28} strokeWidth={2} />
        {messages.length > 0 && !isOpen && (
          <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-black w-5 h-5 rounded-full flex items-center justify-center border-2 border-white shadow-lg">
            {messages.length > 9 ? '9+' : messages.length}
          </span>
        )}
      </motion.button>
    </div>
  );
}
