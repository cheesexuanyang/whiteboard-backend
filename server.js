const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');

const app = express();
const server = http.createServer(app);

// Configure CORS for Netlify frontend
const allowedOrigins = [
  'http://localhost:5173', // Local development
  'http://localhost:3000', // Alternative local
  /\.netlify\.app$/, // All Netlify apps
  /\.netlify\.live$/, // Netlify deploy previews
  process.env.FRONTEND_URL // Your specific Netlify URL
];

const corsOptions = {
  origin: allowedOrigins,
  methods: ["GET", "POST"],
  credentials: true
};

const io = socketIo(server, {
  cors: corsOptions,
  pingTimeout: 60000,
  pingInterval: 25000
});

app.use(cors(corsOptions));
app.use(express.json());

// Health check endpoint (important for Render)
app.get('/health', (req, res) => {
  res.json({ 
    status: 'OK', 
    timestamp: new Date().toISOString(),
    connectedUsers: connectedUsers.size,
    uptime: Math.floor(process.uptime())
  });
});

// Keep-alive endpoint
app.get('/ping', (req, res) => {
  res.json({ 
    pong: true, 
    timestamp: Date.now(),
    message: "Server is awake!" 
  });
});

// Root endpoint
app.get('/', (req, res) => {
  res.json({
    message: "Collaborative Whiteboard Backend",
    status: "running",
    endpoints: {
      health: "/health",
      ping: "/ping"
    }
  });
});

// Store active users and drawing data
let connectedUsers = new Map();
let drawingHistory = [];

// Auto-cleanup old drawing history every 5 minutes
setInterval(() => {
  if (drawingHistory.length > 1000) {
    drawingHistory = drawingHistory.slice(-1000);
    console.log(`🧹 Cleaned up drawing history. Now ${drawingHistory.length} events.`);
  }
}, 300000);

io.on('connection', (socket) => {
  console.log(`👤 User connected: ${socket.id} at ${new Date().toISOString()}`);

  // Send server info to new connections
  socket.emit('server-status', { 
    status: 'connected',
    serverTime: Date.now(),
    totalUsers: connectedUsers.size
  });

  socket.on('user-info', (userData) => {
    const user = {
      id: socket.id,
      name: userData.name,
      avatarColor: userData.avatarColor,
      cursor: { x: 0, y: 0 },
      joinedAt: Date.now()
    };

    connectedUsers.set(socket.id, user);
    
    // Send drawing history to new user
    socket.emit('drawing-history', drawingHistory);
    
    // Update all users about user list
    io.emit('users-update', Array.from(connectedUsers.values()));
    
    // Notify others about new user
    socket.broadcast.emit('user-joined', user);

    console.log(`✅ User ${userData.name} joined. Total users: ${connectedUsers.size}`);
  });

  socket.on('drawing', (data) => {
    const user = connectedUsers.get(socket.id);
    if (!user) return;

    const drawingEvent = {
      ...data,
      userId: socket.id,
      timestamp: Date.now()
    };
    
    drawingHistory.push(drawingEvent);
    socket.broadcast.emit('drawing', drawingEvent);
  });

  socket.on('cursor-move', (data) => {
    const user = connectedUsers.get(socket.id);
    if (user) {
      user.cursor = data;
      socket.broadcast.emit('cursor-move', {
        userId: socket.id,
        ...data
      });
    }
  });

  socket.on('color-change', (color) => {
    const user = connectedUsers.get(socket.id);
    if (user) {
      user.color = color;
      socket.broadcast.emit('user-color-change', {
        userId: socket.id,
        color: color
      });
    }
  });

  socket.on('clear-canvas', () => {
    drawingHistory = [];
    socket.broadcast.emit('clear-canvas');
    console.log(`Canvas cleared by user ${socket.id}`);
  });

  socket.on('disconnect', () => {
    const user = connectedUsers.get(socket.id);
    if (user) {
      console.log(`User ${user.name} disconnected. Total users: ${connectedUsers.size - 1}`);
      connectedUsers.delete(socket.id);
      socket.broadcast.emit('user-left', socket.id);
      io.emit('users-update', Array.from(connectedUsers.values()));
    }
  });

  // Handle ping for connection health
  socket.on('ping', () => {
    socket.emit('pong', { timestamp: Date.now() });
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Whiteboard Backend Server`);
  console.log(`Port: ${PORT}`);
  console.log(`Environment: ${process.env.NODE_ENV || 'development'}`);
  console.log(`Started: ${new Date().toISOString()}`);
  console.log(`Health Check: http://localhost:${PORT}/health`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down gracefully');
  server.close(() => {
    console.log('Process terminated');
  });
});