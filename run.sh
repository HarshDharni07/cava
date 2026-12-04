#!/usr/bin/env bash
# ===================================================
#           CAVA - Context-Aware Vision AI
#               Launcher (Linux / macOS)
# ===================================================

set -e

# Change to the script's directory
cd "$(dirname "$0")"

echo "==================================================="
echo "          CAVA - Context-Aware Vision AI           "
echo "                 Launcher (Linux)                  "
echo "==================================================="
echo ""

# 1. Check Python
if ! command -v python3 &>/dev/null; then
    echo "[ERROR] python3 is not installed. Please install it with: sudo apt install python3 python3-venv"
    exit 1
fi

# 2. Setup backend .env if missing
if [ ! -f "backend/.env" ]; then
    echo "[INFO] Creating backend/.env from template..."
    cp backend/.env.example backend/.env
fi

# 3. Setup frontend .env if missing
if [ ! -f "frontend/.env" ]; then
    echo "[INFO] Creating frontend/.env from template..."
    cp frontend/.env.example frontend/.env
fi

# 4. Setup Python Virtual Environment
if [ ! -d "backend/venv" ]; then
    echo "[INFO] Creating Python virtual environment..."
    python3 -m venv backend/venv
    echo "[INFO] Installing backend dependencies..."
    backend/venv/bin/pip install --upgrade pip
    backend/venv/bin/pip install -r backend/requirements.txt
fi

# 5. Check Node / npm
if ! command -v npm &>/dev/null; then
    echo "[ERROR] npm is not installed. Please install Node.js: sudo apt install nodejs npm"
    exit 1
fi

# 6. Check root node_modules
if [ ! -d "node_modules" ]; then
    echo "[INFO] Installing npm dependencies..."
    npm install
fi

# Cleanup handler on exit (Ctrl+C)
cleanup() {
    echo ""
    echo "[INFO] Shutting down CAVA servers..."
    kill $(jobs -p) 2>/dev/null || true
    exit 0
}
trap cleanup SIGINT SIGTERM EXIT

# 7. Start Backend in background
echo "[INFO] Starting Backend API on http://localhost:8000..."
(cd backend && ./venv/bin/uvicorn main:app --reload --host 0.0.0.0 --port 8000) &
BACKEND_PID=$!

# Wait for backend to boot
sleep 2

# 8. Start Frontend
echo "[INFO] Starting Frontend Dashboard on http://localhost:5173..."
(npm run dev -w cava-frontend) &
FRONTEND_PID=$!

# 9. Open browser if xdg-open exists
if command -v xdg-open &>/dev/null; then
    sleep 2
    xdg-open "http://localhost:5173" 2>/dev/null || true
fi

echo ""
echo "==================================================="
echo " CAVA is running!"
echo " Frontend: http://localhost:5173"
echo " Backend:  http://localhost:8000/docs"
echo " Press CTRL+C to stop all servers."
echo "==================================================="

# Wait for all background jobs
wait
