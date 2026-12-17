import io
import cv2
import numpy as np
import base64
import os
import uuid
import time
import datetime
import threading
import asyncio
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Request, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse
from PIL import Image

import database
import auth
import suspicious_activity
from auth import (
    create_user, authenticate_user, validate_registration_input,
    create_access_token, get_current_user, require_admin,
    get_all_users, delete_user, REMEMBER_ME_EXPIRY, DEFAULT_TOKEN_EXPIRY
)
from pydantic import BaseModel
from typing import Optional, Dict, Any, List

app = FastAPI(title="AI Surveillance System API", version="2.0.0")

# Cross-Origin Resource Sharing (CORS) Configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

os.makedirs("captured_faces", exist_ok=True)
app.mount("/captured_faces", StaticFiles(directory="captured_faces"), name="captured_faces")

# System Status Tracker
SYSTEM_STATUS = {
    "server": "online",
    "models_ready": False,
    "face_model_ready": False,
    "database_ready": True,
    "vector_database_ready": False,
    "anti_spoofing_ready": False,
    "anti_spoofing_model": "Initializing...",
    "environment_model_ready": False,
    "optional_models_ready": False,
    "error": None
}

face_model = None
env_analyzer = None
face_analyzer = None
tts = None
db = None

# Configurable Similarity Threshold (Default 0.5 for cosine distance on FaceNet)
SIMILARITY_THRESHOLD = float(os.environ.get("FACE_SIMILARITY_THRESHOLD", 0.50))

@app.on_event("startup")
def startup_event():
    def load_all_models():
        global face_model, env_analyzer, face_analyzer, tts, db
        print("[STARTUP] Initializing AI Surveillance System backend...")
        
        # 0. Initialize Auth Subsystem & Provision Initial Administrator
        try:
            auth.init_auth_db()
            admin_status = auth.ensure_initial_admin()
            if admin_status.get("created"):
                print(f"[STARTUP] Initial Administrator provisioned: '{admin_status['username']}'")
            else:
                print(f"[STARTUP] Administrator account confirmed: '{admin_status.get('username')}'")
        except Exception as e:
            print(f"[STARTUP] Auth initialization note: {e}")

        # 1. Initialize SQLite Database
        try:
            database.init_db()
            suspicious_activity.init_suspicious_db()
            SYSTEM_STATUS["database_ready"] = True
            print("[STARTUP] SQLite Database initialized.")
        except Exception as e:
            SYSTEM_STATUS["error"] = f"Database error: {e}"
            print(f"[STARTUP] SQLite Database error: {e}")

        # 2. Initialize ChromaDB Vector Database
        try:
            from vector_db import db as vector_db
            db = vector_db
            SYSTEM_STATUS["vector_database_ready"] = True
            print("[STARTUP] ChromaDB Vector Database ready.")
        except Exception as e:
            SYSTEM_STATUS["error"] = f"ChromaDB error: {e}"
            print(f"[STARTUP] ChromaDB error: {e}")

        # 3. Initialize Core FaceNet Model (MTCNN + InceptionResnetV1)
        try:
            from ml_models import FaceRecognitionModel
            face_model = FaceRecognitionModel()
            SYSTEM_STATUS["face_model_ready"] = True
            SYSTEM_STATUS["models_ready"] = True
            print("[STARTUP] Core Face Recognition Model is ONLINE and READY!")
        except Exception as e:
            SYSTEM_STATUS["error"] = f"Face model error: {e}"
            print(f"[STARTUP] Core Face Recognition Model failed to load: {e}")

        # 4. Initialize Anti-Spoofing & Optional Models - fail-safe
        try:
            from ml_models import EnvironmentAnalyzer, FaceAnalyzer
            from anti_spoofing import anti_spoof_engine
            env_analyzer = EnvironmentAnalyzer()
            face_analyzer = FaceAnalyzer()
            SYSTEM_STATUS["environment_model_ready"] = True
            SYSTEM_STATUS["optional_models_ready"] = True
            SYSTEM_STATUS["anti_spoofing_ready"] = True
            SYSTEM_STATUS["anti_spoofing_model"] = "MiniFASNetV2" if anti_spoof_engine.is_neural_ready else "Optical-Spectral"
            print(f"[STARTUP] Anti-Spoofing Guard ONLINE and READY ({SYSTEM_STATUS['anti_spoofing_model']}).")
        except Exception as e:
            SYSTEM_STATUS["anti_spoofing_ready"] = False
            SYSTEM_STATUS["anti_spoofing_model"] = f"Error: {e}"
            print(f"[STARTUP] Anti-Spoofing initialization note: {e}")

        try:
            from tts import tts as t
            tts = t
            print("[STARTUP] TTS system initialized.")
        except Exception as e:
            print(f"[STARTUP] TTS note: {e}")

        print("[STARTUP] Server startup complete. Full pipeline ready for connections.")

    threading.Thread(target=load_all_models, daemon=True).start()


@app.get("/health")
@app.get("/api/health")
async def health_check():
    """Health check endpoint for cloud load balancers and frontends."""
    return {
        "status": "ok",
        "timestamp": datetime.datetime.utcnow().isoformat(),
        "models_ready": SYSTEM_STATUS["models_ready"]
    }

@app.get("/status")
@app.get("/api/status")
async def get_system_status():
    """Detailed subsystem readiness status."""
    return SYSTEM_STATUS

@app.get("/faces")
@app.get("/api/faces")
async def get_faces():
    """Lists all registered faces in the vector database."""
    if not db:
        return {"count": 0, "faces": []}
    return db.get_all_faces()

@app.get("/stats")
@app.get("/api/stats")
async def get_stats():
    """Returns overview statistics for dashboard."""
    if not db:
        return database.get_stats(0)
    all_faces = db.get_all_faces()
    total_known = all_faces.get("count", 0)
    return database.get_stats(total_known)

@app.get("/logs")
@app.get("/api/logs")
async def get_logs(limit: int = 50):
    """Returns historic detection logs."""
    return database.get_logs(limit=limit)


# ==========================================
# AUTHENTICATION & ROLE-BASED ACCESS CONTROL
# ==========================================

class UserRegisterSchema(BaseModel):
    full_name: str
    email: str
    username: str
    password: str
    confirm_password: str

class UserLoginSchema(BaseModel):
    username_or_email: str
    password: str
    remember_me: Optional[bool] = False

class AdminLoginSchema(BaseModel):
    username_or_email: str
    password: str

class AlertStatusUpdateSchema(BaseModel):
    status: str


@app.post("/api/auth/register")
@app.post("/auth/register")
async def register_account(data: UserRegisterSchema):
    """
    Public Normal User Account Registration.
    CRITICAL SECURITY RULE:
    Every account created through this endpoint automatically and immutably receives the 'user' role.
    Admin roles can never be requested or assigned here.
    """
    valid, err_msg = validate_registration_input(
        data.full_name, data.email, data.username, data.password, data.confirm_password
    )
    if not valid:
        return JSONResponse(status_code=400, content={"status": "error", "message": err_msg})
    
    # Strictly enforce role="user"
    user_data, db_err = create_user(
        full_name=data.full_name,
        email=data.email,
        username=data.username,
        password=data.password,
        role="user"
    )
    if db_err:
        return JSONResponse(status_code=400, content={"status": "error", "message": db_err})
    
    token = create_access_token({
        "sub": user_data["id"],
        "username": user_data["username"],
        "email": user_data["email"],
        "role": user_data["role"],
        "full_name": user_data["full_name"]
    }, expires_in_seconds=DEFAULT_TOKEN_EXPIRY)

    return {
        "status": "success",
        "message": "Account created successfully! Welcome to OmniSight.",
        "access_token": token,
        "token_type": "bearer",
        "user": user_data
    }


@app.post("/api/auth/login")
@app.post("/auth/login")
async def login_user(data: UserLoginSchema):
    """
    Normal User Authentication.
    Validates username/email and password against hashed credentials.
    """
    if not data.username_or_email or not data.password:
        return JSONResponse(status_code=400, content={"status": "error", "message": "Username/Email and password are required."})
        
    user_data, auth_err = authenticate_user(data.username_or_email, data.password)
    if auth_err:
        return JSONResponse(status_code=401, content={"status": "error", "message": auth_err})
    
    expiry = REMEMBER_ME_EXPIRY if data.remember_me else DEFAULT_TOKEN_EXPIRY
    token = create_access_token({
        "sub": user_data["id"],
        "username": user_data["username"],
        "email": user_data["email"],
        "role": user_data["role"],
        "full_name": user_data["full_name"]
    }, expires_in_seconds=expiry)

    return {
        "status": "success",
        "message": f"Welcome back, {user_data['full_name']}!",
        "access_token": token,
        "token_type": "bearer",
        "user": user_data
    }


@app.post("/api/auth/admin/login")
@app.post("/auth/admin/login")
async def admin_login(data: AdminLoginSchema):
    """
    Dedicated Administrator Authentication.
    STRICT SERVER-SIDE ENFORCEMENT:
    Rejects normal users. Authenticates only accounts verified with the 'admin' role.
    """
    if not data.username_or_email or not data.password:
        return JSONResponse(status_code=400, content={"status": "error", "message": "Admin credentials required."})
        
    # Strictly require role == 'admin'
    user_data, auth_err = authenticate_user(data.username_or_email, data.password, required_role="admin")
    if auth_err:
        return JSONResponse(status_code=403, content={"status": "error", "message": auth_err})
    
    token = create_access_token({
        "sub": user_data["id"],
        "username": user_data["username"],
        "email": user_data["email"],
        "role": "admin",
        "full_name": user_data["full_name"]
    }, expires_in_seconds=DEFAULT_TOKEN_EXPIRY)

    return {
        "status": "success",
        "message": "Administrative access verified.",
        "access_token": token,
        "token_type": "bearer",
        "user": user_data
    }


@app.get("/api/auth/me")
@app.get("/auth/me")
async def get_my_profile(current_user: dict = Depends(get_current_user)):
    """Returns authenticated profile using server-verified JWT token."""
    return {
        "status": "success",
        "user": current_user
    }


# ==========================================
# ADMIN-PROTECTED MANAGEMENT ENDPOINTS
# ==========================================

@app.get("/api/admin/users")
@app.get("/admin/users")
async def list_registered_users(admin: dict = Depends(require_admin)):
    """Admin-only: lists all registered application users."""
    users = get_all_users()
    return {
        "status": "success",
        "count": len(users),
        "users": users
    }


@app.delete("/api/admin/users/{user_id}")
@app.delete("/admin/users/{user_id}")
async def remove_user(user_id: str, admin: dict = Depends(require_admin)):
    """Admin-only: deletes an existing user account."""
    if user_id == admin["id"]:
        return JSONResponse(status_code=400, content={"status": "error", "message": "Administrators cannot delete their own active account."})
        
    success = delete_user(user_id)
    if not success:
        return JSONResponse(status_code=404, content={"status": "error", "message": "User not found."})
        
    return {"status": "success", "message": "User account successfully deleted."}


@app.get("/api/admin/system-stats")
@app.get("/admin/system-stats")
async def get_admin_system_stats(admin: dict = Depends(require_admin)):
    """Admin-only: comprehensive telemetry and audit overview."""
    users = get_all_users()
    total_faces = db.count() if db else 0
    stats = database.get_stats(total_faces)
    unknown_metrics = database.get_unknown_alert_stats()
    suspicious_metrics = suspicious_activity.get_suspicious_activity_stats()
    
    conn = database.get_connection()
    c = conn.cursor()
    c.execute("SELECT COUNT(*) FROM logs WHERE event_type = 'SPOOF'")
    total_spoofs = c.fetchone()[0]
    c.execute("SELECT COUNT(*) FROM logs")
    total_logs = c.fetchone()[0]
    conn.close()

    return {
        "status": "success",
        "users_count": len(users),
        "faces_count": total_faces,
        "logs_count": total_logs,
        "spoof_alerts": total_spoofs,
        "unknown_alerts": unknown_metrics["total_unknown"],
        "today_unknown": unknown_metrics["today_unknown"],
        "new_unknown_alerts": unknown_metrics["new_alerts"],
        "unknown_metrics": unknown_metrics,
        "suspicious_alerts": suspicious_metrics["total_alerts"],
        "new_suspicious_alerts": suspicious_metrics["new_alerts"],
        "suspicious_metrics": suspicious_metrics,
        "system_status": SYSTEM_STATUS,
        "similarity_threshold": SIMILARITY_THRESHOLD
    }


@app.get("/api/admin/unknown-alerts")
@app.get("/admin/unknown-alerts")
async def get_admin_unknown_alerts(
    limit: int = 100,
    status: Optional[str] = None,
    since_id: Optional[int] = None,
    admin: dict = Depends(require_admin)
):
    """Admin-only: Retrieve unknown person security alerts with review status."""
    clamped_limit = max(1, min(limit, 500))
    alerts = database.get_unknown_alerts(limit=clamped_limit, status_filter=status, since_id=since_id)
    return {
        "status": "success",
        "count": len(alerts),
        "alerts": alerts
    }


@app.get("/api/admin/unknown-alerts/stats")
@app.get("/admin/unknown-alerts/stats")
async def get_admin_unknown_alerts_stats(admin: dict = Depends(require_admin)):
    """Admin-only: Aggregate unknown person security alert metrics."""
    stats = database.get_unknown_alert_stats()
    return {
        "status": "success",
        "stats": stats
    }


@app.patch("/api/admin/unknown-alerts/{alert_id}/status")
@app.post("/api/admin/unknown-alerts/{alert_id}/status")
@app.patch("/admin/unknown-alerts/{alert_id}/status")
@app.post("/admin/unknown-alerts/{alert_id}/status")
async def update_admin_alert_status(
    alert_id: int,
    payload: AlertStatusUpdateSchema,
    admin: dict = Depends(require_admin)
):
    """Admin-only: Update review status of an unknown person security alert."""
    valid_statuses = ("New", "Reviewed", "Resolved")
    matched = [s for s in valid_statuses if s.lower() == payload.status.strip().lower()]
    if not matched:
        return JSONResponse(
            status_code=400,
            content={"status": "error", "message": f"Invalid status '{payload.status}'. Must be one of: {', '.join(valid_statuses)}"}
        )
    
    norm_status = matched[0]
    success = database.update_alert_status(alert_id, norm_status)
    if not success:
        return JSONResponse(status_code=404, content={"status": "error", "message": f"Alert #{alert_id} not found."})
        
    return {
        "status": "success",
        "alert_id": alert_id,
        "new_status": norm_status,
        "message": f"Alert #{alert_id} successfully updated to '{norm_status}'."
    }


@app.get("/api/admin/suspicious-activities")
@app.get("/admin/suspicious-activities")
async def get_admin_suspicious_activities(
    limit: int = 100,
    offset: int = 0,
    category: Optional[str] = None,
    status: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    since_id: Optional[int] = None,
    admin: dict = Depends(require_admin)
):
    """Admin-only: Retrieve rule-based suspicious activity alerts with filtering and pagination."""
    clamped_limit = max(1, min(limit, 500))
    clamped_offset = max(0, offset)
    data = suspicious_activity.get_suspicious_activities(
        limit=clamped_limit,
        offset=clamped_offset,
        category=category,
        status_filter=status,
        start_date=start_date,
        end_date=end_date,
        since_id=since_id,
    )
    return {
        "status": "success",
        "total": data["total"],
        "count": data["count"],
        "alerts": data["alerts"]
    }


@app.get("/api/admin/suspicious-activities/stats")
@app.get("/admin/suspicious-activities/stats")
async def get_admin_suspicious_activities_stats(admin: dict = Depends(require_admin)):
    """Admin-only: Aggregate suspicious activity alert metrics and active rule thresholds."""
    stats = suspicious_activity.get_suspicious_activity_stats()
    return {
        "status": "success",
        "stats": stats,
        "config": suspicious_activity.DEFAULT_CONFIG.to_dict()
    }


@app.patch("/api/admin/suspicious-activities/{alert_id}/status")
@app.post("/api/admin/suspicious-activities/{alert_id}/status")
@app.patch("/admin/suspicious-activities/{alert_id}/status")
@app.post("/admin/suspicious-activities/{alert_id}/status")
async def update_admin_suspicious_activity_status(
    alert_id: int,
    payload: AlertStatusUpdateSchema,
    admin: dict = Depends(require_admin)
):
    """Admin-only: Update review status (New, Reviewed, Resolved) of a suspicious activity alert."""
    valid_statuses = suspicious_activity.VALID_REVIEW_STATUSES
    matched = [s for s in valid_statuses if s.lower() == payload.status.strip().lower()]
    if not matched:
        return JSONResponse(
            status_code=400,
            content={"status": "error", "message": f"Invalid status '{payload.status}'. Must be one of: {', '.join(valid_statuses)}"}
        )

    norm_status = matched[0]
    success = suspicious_activity.update_suspicious_activity_status(alert_id, norm_status)
    if not success:
        return JSONResponse(status_code=404, content={"status": "error", "message": f"Suspicious activity alert #{alert_id} not found."})

    return {
        "status": "success",
        "alert_id": alert_id,
        "new_status": norm_status,
        "message": f"Suspicious activity alert #{alert_id} successfully updated to '{norm_status}'."
    }


# ==========================================
# ADMIN-PROTECTED SURVEILLANCE ANALYTICS
# ==========================================

@app.get("/api/admin/analytics/summary")
@app.get("/admin/analytics/summary")
async def get_admin_analytics_summary(
    range: str = "all",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    admin: dict = Depends(require_admin)
):
    """Admin-only: Aggregate surveillance recognition, unknown, spoof, and access metrics."""
    summary = database.get_analytics_summary(range_preset=range, start_date=start_date, end_date=end_date)
    return {
        "status": "success",
        "range": range,
        "start_date": start_date,
        "end_date": end_date,
        "summary": summary
    }


@app.get("/api/admin/analytics/daily")
@app.get("/admin/analytics/daily")
async def get_admin_analytics_daily(
    range: str = "all",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    admin: dict = Depends(require_admin)
):
    """Admin-only: Daily grouped surveillance activity counts."""
    daily = database.get_daily_analytics(range_preset=range, start_date=start_date, end_date=end_date)
    return {
        "status": "success",
        "range": range,
        "count": len(daily),
        "daily": daily
    }


@app.get("/api/admin/analytics/weekly")
@app.get("/admin/analytics/weekly")
async def get_admin_analytics_weekly(
    range: str = "all",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    admin: dict = Depends(require_admin)
):
    """Admin-only: Weekly grouped surveillance activity comparison."""
    weekly = database.get_weekly_analytics(range_preset=range, start_date=start_date, end_date=end_date)
    return {
        "status": "success",
        "range": range,
        "count": len(weekly),
        "weekly": weekly
    }


@app.get("/api/admin/analytics/access")
@app.get("/admin/analytics/access")
async def get_admin_analytics_access(
    range: str = "all",
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    admin: dict = Depends(require_admin)
):
    """Admin-only: Access granted vs denied statistics."""
    access = database.get_access_analytics(range_preset=range, start_date=start_date, end_date=end_date)
    return {
        "status": "success",
        "range": range,
        "access": access
    }


# ==========================================
# WEBSOCKET: FACE REGISTRATION
# ==========================================
@app.websocket("/ws/register")
async def register_websocket(websocket: WebSocket):
    await websocket.accept()
    print("[WS] Client connected to /ws/register")
    
    # Gracefully wait up to 12 seconds if models are still initializing
    wait_count = 0
    while (not face_model or not db) and wait_count < 24:
        await asyncio.sleep(0.5)
        wait_count += 1
    
    if not face_model or not db:
        print("[WS] Registration rejected: Core models still loading after timeout")
        await websocket.send_json({
            "status": "error",
            "message": "AI models are still initializing in the cloud. Please try again in a few seconds."
        })
        await websocket.close()
        return

    embeddings = []
    identity_name = "Unknown"
    saved_face_crop = None
    spoof_count = 0
    
    try:
        # First message is the person's name
        data = await websocket.receive_text()
        identity_name = data.strip()
        print(f"[REGISTER] Starting registration for identity: '{identity_name}'")
        
        while True:
            data = await websocket.receive_text()
            if data == "DONE":
                print(f"[REGISTER] Received DONE signal. Live frames collected: {len(embeddings)}, Spoofs rejected: {spoof_count}")
                break
                
            if data.startswith("data:image"):
                _, data = data.split(",", 1)
            
            img_bytes = base64.b64decode(data)
            nparr = np.frombuffer(img_bytes, np.uint8)
            frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
            
            if frame is None:
                continue
                
            faces = face_model.detect_faces(frame)
            if faces:
                x, y, w, h = faces[0]
                face_crop = frame[y:y+h, x:x+w]

                # Anti-Spoofing / Liveness Validation during registration
                is_live = True
                liveness_conf = 1.0
                liveness_label = "REAL"
                if face_analyzer:
                    is_live, liveness_conf, liveness_label, details = face_analyzer.analyze_face(frame, (x, y, w, h))

                if not is_live:
                    spoof_count += 1
                    print(f"[REGISTER] Spoof attempt blocked for '{identity_name}': {liveness_label} ({liveness_conf*100:.1f}%)")
                    await websocket.send_json({
                        "status": "spoof_warning",
                        "message": f"Anti-Spoof Alert: Spoof attempt detected ({liveness_label}). Please face the camera directly.",
                        "count": len(embeddings)
                    })
                    continue

                if saved_face_crop is None:
                    saved_face_crop = face_crop.copy()
                
                # Extract L2-normalized embedding from verified live face
                emb = face_model.get_embedding(face_crop)
                embeddings.append(emb)
                await websocket.send_json({"status": "captured", "count": len(embeddings)})
            else:
                await websocket.send_json({"status": "no_face", "count": len(embeddings)})
            
        if len(embeddings) > 0:
            print(f"[REGISTER] Averaging {len(embeddings)} normalized embeddings for '{identity_name}'...")
            avg_emb = np.mean(embeddings, axis=0)
            avg_norm = np.linalg.norm(avg_emb)
            if avg_norm > 1e-10:
                avg_emb = avg_emb / avg_norm
            
            face_id = str(uuid.uuid4())
            
            # Save reference image
            if saved_face_crop is not None:
                image_filename = f"registered_{face_id}.jpg"
                image_path = os.path.join("captured_faces", image_filename)
                cv2.imwrite(image_path, saved_face_crop)
            else:
                image_filename = None

            # Add to ChromaDB and verify
            verified = db.add_face(face_id, identity_name, avg_emb)
            
            if verified:
                # Log registration event
                database.log_event(
                    "REGISTER",
                    f"{identity_name} | REGISTERED | Face enrolled with {len(embeddings)} angles",
                    "Registration Camera",
                    1.0,
                    f"/captured_faces/{image_filename}" if image_filename else None
                )
                print(f"[REGISTER] Success: {identity_name} successfully enrolled and verified in ChromaDB!")
                await websocket.send_json({
                    "status": "success",
                    "message": f"Successfully registered and verified {identity_name} using {len(embeddings)} frames!"
                })
            else:
                await websocket.send_json({
                    "status": "error",
                    "message": "Database storage verification failed. Please try again."
                })
        else:
            if spoof_count > 0:
                await websocket.send_json({
                    "status": "error",
                    "message": f"Registration rejected: {spoof_count} spoof attempt(s) detected. Digital screens, photos, and video replays cannot be registered."
                })
            else:
                await websocket.send_json({
                    "status": "error",
                    "message": "No valid face could be detected in the captured frames. Please ensure your face is well-lit and centered."
                })
            
    except WebSocketDisconnect:
        print(f"[WS] Registration client disconnected for '{identity_name}'")
    except Exception as e:
        print(f"[WS] Registration error: {e}")
        try:
            await websocket.send_json({"status": "error", "message": f"Server error: {str(e)}"})
        except Exception:
            pass


# ==========================================
# WEBSOCKET: LIVE SURVEILLANCE
# ==========================================
@app.websocket("/ws/surveillance")
async def surveillance_websocket(websocket: WebSocket):
    await websocket.accept()
    print("[WS] Client connected to /ws/surveillance")

    last_spoken_time = 0
    last_log_time = 0
    frame_count = 0
    
    try:
        while True:
            data = await websocket.receive_text()
            
            if not face_model or not db:
                await websocket.send_json({
                    "faces": [],
                    "environment": "Loading AI Models in Cloud...",
                    "status": "loading"
                })
                await asyncio.sleep(0.5)
                continue
                
            if data.startswith("data:image"):
                _, data = data.split(",", 1)
            
            try:
                img_bytes = base64.b64decode(data)
                nparr = np.frombuffer(img_bytes, np.uint8)
                frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
            except Exception:
                continue

            if frame is None:
                continue

            frame_count += 1
            faces = face_model.detect_faces(frame)
            results = []
            current_time = time.time()
            
            for (x, y, w, h) in faces:
                face_crop = frame[y:y+h, x:x+w]
                if face_crop.size == 0:
                    continue

                # 4. Anti-Spoofing & Liveness Detection
                is_real = True
                liveness_conf = 1.0
                liveness_label = "REAL"
                details = {}
                if face_analyzer:
                    is_real, liveness_conf, liveness_label, details = face_analyzer.analyze_face(frame, (x, y, w, h))

                # 5. If result is SPOOF or UNCERTAIN, reject immediately
                if not is_real:
                    label_text = "Spoof Detected" if liveness_label == "SPOOF" else "Liveness Failed"
                    results.append({
                        "box": [int(x), int(y), int(w), int(h)],
                        "name": label_text,
                        "score": 0.0,
                        "access": "DENIED",
                        "gender": "N/A",
                        "liveness": liveness_label,
                        "liveness_score": float(liveness_conf),
                        "details": details
                    })
                    continue

                # 6. Proceed with FaceNet recognition only after liveness is confirmed REAL
                embedding = face_model.get_embedding(face_crop)
                name, score = db.search_face(embedding, threshold=SIMILARITY_THRESHOLD)
                
                # 7 & IMPORTANT: ACCESS GRANTED requires BOTH a verified registered match AND is_real == True
                access = "GRANTED" if (name != "Unknown" and is_real) else "DENIED"
                confidence = float(score) if score is not None else 0.0

                results.append({
                    "box": [int(x), int(y), int(w), int(h)],
                    "name": name,
                    "score": confidence,
                    "access": access,
                    "gender": "Person",
                    "liveness": liveness_label,
                    "liveness_score": float(liveness_conf),
                    "details": details
                })

            # Real-time Dynamic Environment & Security Telemetry
            env_caption = "Surveillance Core Active"
            if env_analyzer:
                try:
                    env_caption = env_analyzer.analyze(frame, faces, results)
                except Exception as e:
                    print(f"[ENV] Analysis note: {e}")

            # Enhanced Multi-Face Security Event Logging (Debounced per detection cycle)
            if results and (current_time - last_log_time > 4.0):
                last_log_time = current_time
                audio_announced = False
                H, W = frame.shape[:2]

                for f_idx, item in enumerate(results):
                    f_name = item["name"]
                    f_access = item["access"]
                    f_liveness = item.get("liveness", "REAL")
                    f_live_conf = item.get("liveness_score", 1.0)
                    f_conf = item["score"]
                    box = item["box"]
                    
                    bx, by, bw, bh = box
                    bx, by = max(0, bx), max(0, by)
                    bw, bh = min(bw, W - bx), min(bh, H - by)
                    if bw <= 0 or bh <= 0:
                        continue

                    if f_liveness == "SPOOF":
                        event_type = "SPOOF"
                        prefix = "spoof"
                    elif f_access == "GRANTED":
                        event_type = "KNOWN"
                        prefix = "known"
                    else:
                        event_type = "UNKNOWN"
                        prefix = "unknown"

                    image_filename = f"{prefix}_{int(current_time)}_f{f_idx}.jpg"
                    image_path = os.path.join("captured_faces", image_filename)
                    cv2.imwrite(image_path, frame[by:by+bh, bx:bx+bw])

                    log_text = f"{f_name} | {f_access} | Liveness: {f_liveness} ({f_live_conf*100:.1f}%) | {env_caption}"
                    event_id = database.log_event(event_type, log_text, "Main Camera", f_conf, f"/captured_faces/{image_filename}", review_status="New")
                    if event_id:
                        try:
                            suspicious_activity.evaluate_for_event(event_id)
                        except Exception as sa_err:
                            print(f"[SUSPICIOUS] Rule evaluation note: {sa_err}")

                    # Audio Alerts: Prioritize Spoof/Unknown, play at most once per cycle
                    if tts and not audio_announced:
                        if f_liveness == "SPOOF":
                            tts.speak("Security Alert. Face spoofing attempt detected.")
                            audio_announced = True
                        elif f_access == "DENIED":
                            tts.speak("Alert. Unknown individual detected.")
                            audio_announced = True
                        elif f_access == "GRANTED" and f_idx == 0:
                            tts.speak(f"Welcome {f_name}.")
                            audio_announced = True

            await websocket.send_json({
                "faces": results,
                "environment": env_caption,
                "status": "active"
            })
            
    except WebSocketDisconnect:
        print("[WS] Surveillance client disconnected")
    except Exception as e:
        print(f"[WS] Surveillance error: {e}")

if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    print(f"[STARTUP] Binding Uvicorn to 0.0.0.0:{port}")
    uvicorn.run(app, host="0.0.0.0", port=port)