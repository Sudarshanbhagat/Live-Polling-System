/\/\/\/\/\Live Polling System/\/\/\/\/\

\\Overview of my work-

This project is a real-time polling application built using React, Node.js, Socket.io, and MongoDB. The objective was to design a resilient system that handles real-world conditions such as refreshes, late joins, duplicate submissions, and server restarts while maintaining correctness and consistency.

The system supports two roles:
a)Teacher
b)Student

The teacher creates timed polls and monitors responses in real time. Students join a session, submit a single answer within the time window, and view live results.The focus of this implementation is correctness, resilience, and clean separation of concerns rather than visual complexity.

\\Assignment Requirements and Implementation Approach

a)Teacher Requirements

--Poll Creation
The teacher can create a question with multiple options and define a time limit.

#Implementation approach:

Poll data is validated on the backend before being stored.
The server stores a start timestamp and duration.
The server controls poll lifecycle state (active / ended).

--Live Dashboard
The teacher sees real-time vote percentage updates.

#Implementation approach:

Votes trigger recalculation of results on the server.
Updated aggregates are emitted through Socket.io.
The UI renders server-provided percentages only.

--Poll History and Persistence
Poll data must be stored in a database.

#Implementation approach:

Polls and votes are stored in MongoDB.
Active state is not dependent on in-memory variables.
Data remains available across refresh and reconnect.

--Detailed Results
I am confused Here ,as this is a polling system why did they mention the answer is correct or not as it is most likely a voting system

b)Student Requirements

--Onboarding
Students enter a name when joining.

#Implementation approach:
The name is stored per session.
It is used for duplicate vote protection.

--Real-Time Poll Delivery
Students receive the question instantly.

#Implementation approach:
When a poll is active, it is emitted to all connected clients.
Late joiners receive active poll state upon connection.

--Timer Synchronization
Late joiners must see remaining time, not full duration.

#Implementation approach:
Remaining time is calculated dynamically using server time.
The server timestamp is treated as authoritative.
The client timer is visual only.

--Single Vote Submission
Students can vote only once per poll.

#Implementation approach:
Application-level duplicate vote check.
Database-level unique constraint on pollId and studentName.
Both layers protect against race conditions.

--Maximum Time Enforcement
Votes after expiration must be rejected.

#Implementation approach:
Vote requests are validated against server time.
Expired polls cannot accept new votes.
Client-side manipulation does not bypass backend enforcement.
System Resilience

--Late Join Handling
Remaining time is computed using stored start timestamp. Students joining mid-session receive accurate remaining time.

--Page Refresh Recovery
On refresh, clients reconnect and fetch active poll state from the backend. The UI reconstructs the session without restarting the poll.

--Server Restart Recovery
Active poll state is persisted in the database. On server startup, the system checks for active polls and recalculates remaining time. This prevents session loss.

--Race Condition Prevention
Concurrent vote submissions are handled safely using layered validation and database constraints.

\\Architecture Overview

a)Backend:

Express and Socket.io for real-time communication.
Service-based architecture to separate business logic.
Validation layer for all incoming payloads.
Timer service for poll lifecycle control.
MongoDB for persistent state.

b)Frontend:

React with custom hooks for socket handling and timer logic.
Role-based rendering for Teacher and Student.
UI strictly driven by server state.
Business logic does not reside in socket listeners or React components. All critical operations are delegated to services.

\\Engineering Challenges

a)Database Setup
Initial implementation used PostgreSQL. Local authentication configuration introduced development friction. To maintain focus on system design and reduce environment overhead, the database was migrated to MongoDB while preserving service structure.

b)Timer Consistency
Early implementations relied more heavily on client timing. This was refactored so that all timing logic originates from the server, ensuring consistency across participants.

c)State Restoration
Careful design was required to avoid creating multiple active polls after refresh or restart. Poll lifecycle state is explicitly tracked and validated.

d)Duplicate Vote Handling
Concurrent submissions required layered safeguards. Combining application-level checks with database-level constraints ensured data integrity.

e)Chat Extension
Chat functionality was extended to allow teacher participation. Teacher messages are visually distinguishable while maintaining a shared event flow.

\\Design Principles

The following principles guided development:
The server is always authoritative.
Clients are not trusted for validation.
State must survive refresh and restart.
Business logic must be isolated from transport.
Enhancements must not disturb existing flows.

\\How to Run

--Install dependencies
npm install

--Create a .env file with:
MONGO_URI=mongodb://localhost:27017/live-polling
PORT=3000

--Start development server
npm run dev

--Open in browser
http://localhost:3000

What This Project Demonstrates

Real-time system design
Backend authority enforcement
Resilience under refresh and restart
Race condition handling
Service-oriented backend structure
Clean separation of concerns

AND THE END--

This system was built iteratively with attention to edge cases and structural integrity. Each feature was implemented in a way that preserves stability and prevents regressions.

\\\\\\The final result is a stable, resilient real-time polling application that behaves predictably even under non-ideal conditions such as refresh, reconnect, and concurrent interaction.