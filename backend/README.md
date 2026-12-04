# CAVA Backend

The CAVA Backend is a real-time computer vision pipeline powered by FastAPI, YOLOv8 (Object Detection), SORT (Tracking), and ResNet18 Places365 (Scene Classification).

## Prerequisites

- Python 3.12+
- PostgreSQL 16
- A webcam (or a video file)

---

## 🚀 How to Start the Backend

Whenever you want to start the AI engine, open a terminal and run these three commands:

```bash
# 1. Navigate to the backend folder
cd /home/draggy/projects/cava/v0/backend

# 2. Activate the virtual environment
source venv/bin/activate

# 3. Start the FastAPI server
uvicorn main:app --reload
```

### What happens when it starts?
1. The camera light will turn on (it defaults to your laptop's main webcam).
2. The AI will start processing frames, tracking objects, and detecting "interactions" (like "Laptop Work" or "Phone Usage").
3. The data is saved to your PostgreSQL database automatically.
4. The live data is streamed over a WebSocket for the React frontend to consume.

---

## 🛠️ Configuration (`.env`)

You can control how the AI behaves by editing the `backend/.env` file:

- **`CAMERA_SOURCE`**: Set to `0` for your main webcam, `1` for an external USB webcam, or put an absolute file path (e.g., `/home/draggy/Videos/test.mp4`) to process a pre-recorded video instead of a live camera.
- **`YOLO_CONFIDENCE`**: Determines how confident the AI must be to count an object. Default is `0.5` (50%). Increase this to `0.7` if you are seeing "ghost" detections, or lower it to `0.3` if it's missing objects in dark lighting.
- **`DB_PASSWORD`**: Ensure this matches the `postgres` user password in your database.

---

## 🌐 Verifying It Works

Once the server is running, you can test it by opening your web browser and going to:
**http://localhost:8000/health**

If it's working, you will see a successful JSON response:
```json
{"status":"ok","service":"CAVA API","pipeline_running":true}
```

You can also view the automatically generated API documentation (Swagger UI) at:
**http://localhost:8000/docs**
