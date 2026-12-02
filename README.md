# CivicPulse 🏙️
### A Unified Civic Issue Reporting & Management Platform

**Making communities better through transparent reporting, smarter management, and accountable resolution.**

CivicPulse is a privacy-conscious, location-aware civic and campus issue reporting platform designed to connect citizens with the organizations responsible for solving local problems.

From broken roads and damaged streetlights to drainage problems and campus maintenance issues, CivicPulse provides a centralized platform where people can report problems, organizations can manage complaints, and everyone can track resolution progress.

The platform supports multiple independent organizations, including colleges, universities, municipalities, and other institutions, through a unified system.

---

## 🌟 Key Highlights

- 📍 **Location-Based Reporting** – Report problems with geographical coordinates and optional evidence photos.
- 🗺️ **Interactive Public Map** – Explore anonymized issue locations using Leaflet and OpenStreetMap.
- 🔍 **Duplicate Issue Detection** – Identify potentially duplicate reports and track their progress.
- 🔐 **Role-Based Access Control** – Different permissions for citizens, moderators, administrators, and platform administrators.
- 🏢 **Multi-Organization Support** – Multiple organizations can independently manage their complaints.
- 📊 **Public Transparency** – View anonymized issue statistics and public complaint information.
- 🔔 **Resolution Tracking** – Follow complaint status updates and resolution milestones.
- 🛡️ **Privacy-Focused Design** – Protect private user information and restrict access to organization-specific data.

---

## 🎯 The Problem

People frequently experience everyday civic and campus problems:

- Damaged roads and potholes
- Blocked drainage systems
- Broken streetlights
- Waste management issues
- Drinking water problems
- Campus infrastructure maintenance

However, reporting these issues is often difficult. People may not know where to report a problem, who is responsible, or whether their complaint has been addressed.

Organizations also struggle with managing scattered complaints, identifying repeated issues, and maintaining transparency.

## 💡 Our Solution

CivicPulse brings the reporting and resolution process into one centralized platform.

**How it works:**

1. A citizen selects an organization and reports a problem.
2. The citizen adds a description, location, and optional evidence photo.
3. The organization receives and manages the complaint.
4. Authorized staff review, categorize, and update its status.
5. Citizens track progress and receive resolution updates.
6. An anonymized version of eligible issue information can appear on the public transparency portal.

---

## ✨ Features

### 1. Citizen Portal
- Citizen registration and authentication.
- Submit complaints with descriptions and locations.
- Upload optional evidence photos.
- Select an active organization.
- Privately track submitted complaints.
- View status milestones.
- Submit resolution feedback.
- View anonymized duplicate-report progress.

### 2. Public Transparency Portal
- Browse anonymized public issue information.
- Explore issue locations on an interactive map.
- View approximate geographical markers.
- Access aggregated issue statistics.
- Discover publicly available complaint updates.

### 3. Organization Management
- Organization-specific dashboards.
- Complaint management and categorization.
- Assign and manage issue workflows.
- Review and moderate citizen submissions.
- Track issue status and resolution progress.
- Manage departments and authorized staff.

### 4. Platform Administration
- Platform-wide organization management.
- Organization administrator management.
- Role and permission management.
- Controlled administrative access.
- Organization and department isolation.

### 5. Privacy & Security
- JWT-based authentication.
- Role-Based Access Control (RBAC).
- Organization and department-level data isolation.
- Strict request validation.
- Protected API endpoints.
- Restricted access to private evidence and citizen information.

---

## 👥 User Roles

| Role | Responsibility |
|---|---|
| Citizen | Report issues and track complaints |
| Moderator | Review and moderate reports |
| Department Admin | Manage department-level complaints |
| Organization Admin | Manage organization operations and staff |
| Platform Super Admin | Manage the overall platform |

Each role has specific permissions enforced by the backend.

---

## 🛠️ Technology Stack

### Frontend
- React.js
- JavaScript
- HTML5
- CSS3
- Vite
- Leaflet
- OpenStreetMap

### Backend
- Python
- FastAPI
- Pydantic v2
- SQLAlchemy 2.0
- Alembic

### Database
- PostgreSQL

### Authentication & Security
- JWT Authentication
- Role-Based Access Control (RBAC)
- Password Hashing
- Organization-Level Data Isolation

### Testing & Development
- Pytest
- Git
- GitHub
- Visual Studio Code

---

## 🏗️ System Architecture

CivicPulse follows a modular frontend-backend architecture.

```text
                 CIVICPULSE
                     |
          +----------+----------+
          |                     |
      FRONTEND               BACKEND
          |                     |
       React.js               FastAPI
          |                     |
       Vite UI             API Routers
          |                     |
      AuthContext          Services Layer
          |                     |
    Protected Routes       Database Layer
          |                     |
       API Client          SQLAlchemy ORM
          |                     |
          +----------+----------+
                     |
                 PostgreSQL
```

**Architecture principles:**

- Separation of frontend and backend responsibilities.
- Modular API routing and service layers.
- Centralized authentication and authorization.
- Organization-aware data access.
- Validated request and response schemas.
- Maintainable and testable code structure.

---

## 📁 Project Structure

```text
civic-platform/
│
├── backend/
│   ├── alembic/
│   ├── app/
│   │   ├── api/
│   │   ├── config/
│   │   ├── database/
│   │   ├── models/
│   │   ├── schemas/
│   │   ├── services/
│   │   └── main.py
│   ├── tests/
│   ├── .env.example
│   ├── alembic.ini
│   └── requirements.txt
│
├── frontend/
│   ├── src/
│   ├── index.html
│   ├── package.json
│   ├── package-lock.json
│   ├── vite.config.js
│   └── .env.example
│
├── docs/
├── .gitignore
├── CivicPulse.bat
└── README.md
```

---

## ⚙️ Getting Started

Follow these steps to run CivicPulse locally.

### Prerequisites

Install the following:

- Python 3.10+
- Node.js and npm
- PostgreSQL
- Git

### 1. Clone the Repository

```bash
git clone https://github.com/shubhajit999/civicpulse.git
```

```bash
cd civicpulse
```

### 2. Backend Setup

Create and activate a Python virtual environment:

```bash
python -m venv .venv
```

Windows PowerShell:

```powershell
.\.venv\Scripts\Activate.ps1
```

Install backend dependencies:

```bash
pip install -r backend/requirements.txt
```

Configure environment variables using the backend example file:

```powershell
Copy-Item backend/.env.example backend/.env
```

Configure your PostgreSQL database connection and other required environment variables according to the example file.

Run database migrations:

```powershell
cd backend
alembic upgrade head
```

Start the backend server:

```bash
uvicorn app.main:app --reload
```

Backend address:

`http://127.0.0.1:8000`

API documentation:

`http://127.0.0.1:8000/docs`

### 3. Frontend Setup

Open another terminal from the project root.

Navigate to the frontend:

```bash
cd frontend
```

Install dependencies:

```bash
npm install
```

Configure the frontend environment variables using the provided example file, if required.

Start the development server:

```bash
npm run dev
```

Open the local frontend URL displayed in your terminal.

---

## 🔒 Privacy & Security

CivicPulse is designed with privacy and access control in mind.

- Private citizen information is not intended for public exposure.
- Public issue information uses anonymized data.
- Approximate location markers are used on the public map.
- Protected operations require appropriate authorization.
- Organization and department data access is restricted.
- Evidence photos and private complaint details are access-controlled.

**Important:** CivicPulse is currently a local development prototype. It has not been configured for production cloud deployment. Production use would require additional security reviews, infrastructure configuration, monitoring, and privacy validation.

---

## 🚧 Project Status

<sub>Development Stage: Local Prototype</sub>

CivicPulse is being developed as a practical civic technology project.

The project focuses on:

- Building a functional multi-organization reporting system.
- Improving complaint management workflows.
- Providing transparent issue tracking.
- Maintaining privacy and secure access control.
- Creating a scalable and maintainable architecture.

---

## 🔮 Future Improvements

Potential future enhancements include:

- AI-powered complaint categorization.
- Smarter duplicate issue detection.
- Automated issue prioritization.
- Advanced analytics and reporting.
- Real-time notification integration.
- Improved geographical issue analysis.
- Mobile application support.
- Production-ready cloud deployment.

---

## 🎓 Project Purpose

CivicPulse is developed as an academic and practical software engineering project to explore how modern web technologies can help solve real-world community problems.

It demonstrates the application of full-stack development, REST APIs, relational databases, authentication, authorization, geographical data visualization, and modular software architecture.

---

## 👨‍💻 Developer

**Shubhajit Karak**

Computer Science & Engineering Student

- GitHub: [@shubhajit999](https://github.com/shubhajit999)
- Project Repository: [CivicPulse](https://github.com/shubhajit999/civicpulse)

---

## 📜 License

A license has not yet been specified for this repository. All rights are reserved by the project owner unless a license is added.

---

**CivicPulse — Report Problems. Track Progress. Build Better Communities.** 🏙️
