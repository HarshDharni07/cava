import uuid
from sqlalchemy import Column, Integer, String, Float, Boolean, Text, TIMESTAMP, ForeignKey, Index
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.sql import func
from sqlalchemy.orm import relationship

from db.connection import Base

# ==========================================
# 1. HARDWARE & ZONES
# ==========================================

class Camera(Base):
    __tablename__ = "cameras"

    id         = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    name       = Column(String, nullable=False) 
    type       = Column(String)                 
    status     = Column(String, default='offline') 
    location   = Column(String)                 
    fps        = Column(Integer)
    created_at = Column(TIMESTAMP(timezone=True), server_default=func.now())

    tracks     = relationship("Track", back_populates="camera", cascade="all, delete-orphan")
    detections = relationship("Detection", back_populates="camera", cascade="all, delete-orphan")
    alerts     = relationship("Alert", back_populates="camera", cascade="all, delete-orphan")
    zones      = relationship("CameraZone", back_populates="camera", cascade="all, delete-orphan")

class CameraZone(Base):
    __tablename__ = "camera_zones"

    id          = Column(Integer, primary_key=True, autoincrement=True)
    camera_id   = Column(UUID(as_uuid=True), ForeignKey("cameras.id", ondelete="CASCADE"), index=True)
    name        = Column(String, nullable=False) 
    zone_type   = Column(String)                 
    coordinates = Column(JSONB)                  
    
    camera      = relationship("Camera", back_populates="zones")

# ==========================================
# 2. CORE AI ENGINE (THESIS OBJECTIVES)
# ==========================================

class Track(Base):
    __tablename__ = "tracks"

    id                  = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    camera_id           = Column(UUID(as_uuid=True), ForeignKey("cameras.id", ondelete="CASCADE"), index=True)
    
    object_type         = Column(String, nullable=False) 
    primary_interaction = Column(String, nullable=True)  # CRITICAL FOR THESIS
    
    start_time          = Column(TIMESTAMP(timezone=True), server_default=func.now())
    end_time            = Column(TIMESTAMP(timezone=True))
    duration_secs       = Column(Float, default=0.0)
    status              = Column(String, default='active') 

    camera = relationship("Camera", back_populates="tracks")
    points = relationship("TrackPoint", back_populates="track", cascade="all, delete-orphan")
    
    __table_args__ = (Index('idx_track_time', 'start_time', 'end_time'),)

class TrackPoint(Base):
    __tablename__ = "track_points"

    id         = Column(Integer, primary_key=True, autoincrement=True)
    track_id   = Column(UUID(as_uuid=True), ForeignKey("tracks.id", ondelete="CASCADE"), index=True)
    x          = Column(Float, nullable=False)
    y          = Column(Float, nullable=False)
    frame_time = Column(TIMESTAMP(timezone=True), server_default=func.now())

    track      = relationship("Track", back_populates="points")

class Detection(Base):
    __tablename__ = "detections"

    id          = Column(Integer, primary_key=True, autoincrement=True)
    camera_id   = Column(UUID(as_uuid=True), ForeignKey("cameras.id", ondelete="CASCADE"), index=True)
    track_id    = Column(UUID(as_uuid=True), ForeignKey("tracks.id", ondelete="SET NULL"), nullable=True)
    
    object_type = Column(String(50), nullable=False)
    confidence  = Column(Float, nullable=False)
    bbox        = Column(JSONB)
    interaction = Column(String(100), nullable=True)   # e.g. "Laptop Work", "Idle"
    
    frame_time  = Column(TIMESTAMP(timezone=True), server_default=func.now())
    camera      = relationship("Camera", back_populates="detections")
    
    __table_args__ = (Index('idx_detection_cam_time', 'camera_id', 'frame_time'),)

class Scene(Base):
    __tablename__ = "scenes"

    id          = Column(Integer, primary_key=True, autoincrement=True)
    camera_id   = Column(UUID(as_uuid=True), ForeignKey("cameras.id", ondelete="CASCADE"), index=True)
    label       = Column(String, nullable=False) 
    environment = Column(String)                 
    confidence  = Column(Float)
    detected_at = Column(TIMESTAMP(timezone=True), server_default=func.now())

# ==========================================
# 3. OPERATIONS & ALERTS
# ==========================================

class Alert(Base):
    __tablename__ = "alerts"

    id               = Column(Integer, primary_key=True, autoincrement=True)
    camera_id        = Column(UUID(as_uuid=True), ForeignKey("cameras.id", ondelete="CASCADE"), index=True)
    
    type             = Column(String, nullable=False)      
    severity         = Column(String(10), nullable=False)  
    message          = Column(Text, nullable=False)
    location         = Column(String)                      
    status           = Column(String, default='active')    
    
    detected_at      = Column(TIMESTAMP(timezone=True), server_default=func.now())
    camera           = relationship("Camera", back_populates="alerts")

# ==========================================
# 4. SYSTEM SETTINGS & CONFIGURATION
# ==========================================

class SystemConfig(Base):
    __tablename__ = "system_config"
    id                    = Column(Integer, primary_key=True, autoincrement=True)
    system_name           = Column(String, default="CAVA Vision System")
    timezone              = Column(String, default="Asia/Kolkata")
    theme                 = Column(String, default="dark")
    refresh_interval      = Column(Integer, default=10)
    email_notifications   = Column(Boolean, default=True)
    desktop_notifications = Column(Boolean, default=True)

class CameraConfig(Base):
    """
    Stores live camera connection settings.
    Replaces per-deployment .env camera variables so the source can be
    changed from the Settings UI without touching any files on disk.
    """
    __tablename__ = "camera_config"

    id               = Column(Integer, primary_key=True, autoincrement=True)
    source           = Column(String, nullable=False, default="0")   # URL or int index
    mode             = Column(String, nullable=False, default="laptop")  # usb | wifi | laptop
    wifi_ip          = Column(String, nullable=True)                  # only used in wifi mode
    zone_type        = Column(String, nullable=False, default="desk") # desk | overhead | break_room
    yolo_confidence  = Column(Float, default=0.40)
    updated_at       = Column(TIMESTAMP(timezone=True), server_default=func.now())


class ModelConfig(Base):
    __tablename__ = "model_config"
    id                   = Column(Integer, primary_key=True, autoincrement=True)
    detection_model      = Column(String, default="YOLOv8")
    confidence_threshold = Column(Float, default=0.50)
    tracking_algorithm   = Column(String, default="DeepSORT")
    use_gpu              = Column(Boolean, default=True)

class StorageConfig(Base):
    __tablename__ = "storage_config"
    id             = Column(Integer, primary_key=True, autoincrement=True)
    storage_type   = Column(String, default="local")
    retention_days = Column(Integer, default=30)
    auto_delete    = Column(Boolean, default=True)

class AlertRule(Base):
    __tablename__ = "alert_rules"
    id                = Column(Integer, primary_key=True, autoincrement=True)
    name              = Column(String, nullable=False)
    object_class      = Column(String)  
    min_duration_secs = Column(Integer) 
    severity          = Column(String)  
    enabled           = Column(Boolean, default=True)

class User(Base):
    __tablename__ = "users"
    id            = Column(Integer, primary_key=True, autoincrement=True)
    name          = Column(String, nullable=False)
    email         = Column(String, unique=True, nullable=False)
    password_hash = Column(String, nullable=False)
    role          = Column(String, default="viewer") 
    created_at    = Column(TIMESTAMP(timezone=True), server_default=func.now())
