FROM python:3.11-slim

# Non-root user required by Hugging Face Spaces
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    YOLO_CONFIG_DIR=/tmp/Ultralytics \
    MPLCONFIGDIR=/tmp/matplotlib

WORKDIR /app

# Install system dependencies for OpenCV / Matplotlib
USER root
RUN apt-get update && apt-get install -y --no-install-recommends \
    libglib2.0-0 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*
USER user

# Install Python dependencies (swap opencv-python for headless in container)
COPY --chown=user requirements.txt .
RUN sed 's/^opencv-python/opencv-python-headless/' requirements.txt > requirements.docker.txt \
    && pip install --no-cache-dir --user -r requirements.docker.txt

# Copy backend source and model weights
COPY --chown=user . .

# Hugging Face Spaces listens on port 7860
EXPOSE 7860

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "7860"]
