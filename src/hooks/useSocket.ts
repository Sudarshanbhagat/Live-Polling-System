import { useEffect, useRef, useState } from 'react';
import io from 'socket.io-client';

export const useSocket = () => {
  const socketRef = useRef<ReturnType<typeof io> | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    // Initialize Socket.io client — connects to server automatically
    const socket = io();
    socketRef.current = socket;

    // Track connection state so UI can show connected/disconnected status
    socket.on('connect', () => setIsConnected(true));
    socket.on('disconnect', () => setIsConnected(false));

    // Cleanup: disconnect when hook unmounts
    return () => {
      socket.disconnect();
    };
  }, []);

  return { socket: socketRef.current, isConnected };
};
