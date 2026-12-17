# AI-Enabled Digital Surveillance and Tracking System

An AI-powered digital surveillance and tracking platform that integrates facial recognition, anti-spoofing technology, user authentication, and suspicious activity monitoring to provide an intelligent surveillance solution.

## Overview

The AI-Enabled Digital Surveillance and Tracking System is designed to enhance traditional surveillance through artificial intelligence and computer vision.

The system combines FaceNet-based facial recognition, MiniFASNetV2-based anti-spoofing, real-time monitoring, and an administrative dashboard to support identity verification and suspicious activity detection.

It provides a centralized platform for managing users, monitoring surveillance activities, and reviewing unknown-person alerts.

## Key Features

### 1. Facial Recognition

- Face detection and recognition using FaceNet.
- Facial feature extraction and embedding generation.
- Face registration and identity matching.
- Facial similarity-based recognition.

### 2. AI-Based Anti-Spoofing

- Integration of MiniFASNetV2 for face anti-spoofing.
- Liveness detection to distinguish genuine faces from presentation attacks.
- Classification of detection results into REAL, SPOOF, and UNCERTAIN.
- Optical and spectral feature-based analysis.

### 3. User Authentication and Administration

- User registration and login.
- Secure password hashing using PBKDF2.
- JWT-based authentication.
- Role-based access control.
- Separate administrative account management.

### 4. Unknown Person Alert Center

- Identification and logging of unknown individuals.
- Centralized unknown-person alert management.
- Alert review and resolution workflow.
- Status tracking: New, Reviewed, and Resolved.

### 5. Suspicious Activity Detection

- AI-assisted suspicious activity monitoring.
- Activity analysis and event logging.
- Detection results for administrative review.

### 6. Monitoring Dashboard

- Centralized surveillance dashboard.
- User and administrative management.
- Surveillance activity monitoring.
- Alert management and analytics.

## Technology Stack

| Component             | Technologies                    |
| --------------------- | ------------------------------- |
| Frontend              | Next.js 14, React 18            |
| Programming Languages | Python, TypeScript              |
| Styling               | Tailwind CSS                    |
| Backend Framework     | FastAPI                         |
| AI / Deep Learning    | PyTorch                         |
| Facial Recognition    | FaceNet                         |
| Anti-Spoofing         | MiniFASNetV2                    |
| Computer Vision       | OpenCV                          |
| Image Processing      | Pillow                          |
| Database              | SQLite                          |
| Authentication        | JWT, PBKDF2                     |
| API Communication     | REST API, WebSockets            |
| Development Tools     | Visual Studio Code, Git, GitHub |

## System Architecture

The system follows a frontend-backend architecture.

**Frontend Layer**

- Built using Next.js and React.
- Provides the surveillance dashboard and administrative interface.
- Communicates with the backend through API requests and WebSockets.

**Backend Layer**

- Developed using FastAPI.
- Handles authentication, database operations, and surveillance processing.
- Coordinates facial recognition and anti-spoofing operations.

**AI Processing Layer**

- FaceNet performs facial feature extraction and recognition.
- MiniFASNetV2 supports facial anti-spoofing.
- Computer vision modules process image and video inputs.

**Database Layer**

- SQLite stores application data and surveillance records.

## Project Structure

```text
AI-Enabled-Digital-Surveillance-And-Tracking-System/
│
├── backend/
│   ├── models/
│   ├── server.py
│   ├── auth.py
│   ├── database.py
│   ├── ml_models.py
│   ├── anti_spoofing.py
│   ├── suspicious_activity.py
│   ├── vector_db.py
│   ├── tts.py
│   ├── requirements.txt
│   └── run_server.bat
│
├── frontend/
│   ├── app/
│   ├── public/
│   ├── config.ts
│   ├── package.json
│   └── next.config.mjs
│
├── .gitignore
└── README.md
```

## Installation and Setup

### Prerequisites

Install the following:

- Python 3.10
- Node.js and npm
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/ryuu0904/-AI-Digital-Surveillance-And-Tracking-System.git
```

Navigate into the project directory:

```bash
cd -AI-Digital-Surveillance-And-Tracking-System
```

### 2. Backend Setup

Navigate to the backend directory:

```bash
cd backend
```

Create a Python virtual environment:

```bash
python -m venv venv
```

Activate the environment on Windows:

```bash
venv\Scripts\activate
```

Install the dependencies:

```bash
pip install -r requirements.txt
```

Start the FastAPI server:

```bash
python -m uvicorn server:app --host 0.0.0.0 --port 8000 --reload
```

The backend will be available at:

`http://localhost:8000`

### 3. Frontend Setup

Open another terminal and navigate to the frontend directory:

```bash
cd frontend
```

Install the dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

The frontend will be available at:

`http://localhost:3000`

### 4. Backend Configuration

The frontend uses the following environment variable to configure the backend connection:

```env
NEXT_PUBLIC_BACKEND_URL=http://localhost:8000
```

For deployment, replace this value with the deployed backend URL.

The WebSocket endpoint is automatically derived from the configured backend URL.

## AI Models

### FaceNet

FaceNet is used for facial feature extraction and recognition. It generates numerical facial embeddings that can be compared to identify registered individuals.

### MiniFASNetV2

MiniFASNetV2 is integrated for facial anti-spoofing and liveness detection. It helps distinguish genuine facial presentations from spoofing attempts.

## Security Considerations

- Passwords are hashed before storage.
- JWT-based authentication protects authenticated application operations.
- Role-based access control separates user and administrative permissions.
- Biometric information and authentication data should be handled securely.
- Deployment environments should use HTTPS and appropriately configured secrets.

**Privacy Notice:** Do not upload real facial images, biometric embeddings, database backups, passwords, or environment secrets to public repositories.

## Future Enhancements

- Improved real-time surveillance analytics.
- Enhanced facial recognition accuracy.
- Advanced suspicious activity classification.
- Scalable cloud deployment.
- Improved alert notification mechanisms.
- Additional monitoring and reporting capabilities.

## Project Information

**Project:** AI-Enabled Digital Surveillance and Tracking System

**Domain:** Artificial Intelligence, Machine Learning, Deep Learning and Computer Vision

**Application Type:** Web-Based AI Surveillance Platform

**Academic Project:** B.Tech Computer Science and Engineering (AI & ML)

## Acknowledgements

We acknowledge the developers and contributors of the open-source frameworks and AI technologies used in this project, including FastAPI, PyTorch, FaceNet, OpenCV, Next.js, and React.
