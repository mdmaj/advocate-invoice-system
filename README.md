# AdvocateDesk – Advocate Invoice Management System

**AdvocateDesk** is an offline desktop application designed to simplify advocate panel management and invoice generation for legal professionals.

## Project Overview

The application is being developed to manage multiple advocates, their associated banks and companies, and their invoices through a centralized desktop interface.

## Key Features

- **Dashboard:** Overview of advocates, invoices and billing activity.
- **Advocate Management:** Add, edit, search and manage advocate profiles.
- **Banks & Companies:** Manage bank/company details and associate them with advocates.
- **Invoice Management:** Create, view and manage invoices.
- **Invoice Generation:** Generate structured invoices with multiple case/service entries.
- **Expenses:** Track business-related expenses.
- **Reports:** View invoice and financial summaries.
- **Settings:** Manage application preferences.

## Technology Stack

- React.js
- TypeScript
- Vite
- Tailwind CSS
- Electron.js
- SQLite (planned local database integration)
- Lucide React Icons

## Application Architecture

AdvocateDesk is designed as an offline-first desktop application.

```text
React + TypeScript Frontend
          |
      Electron IPC
          |
   Electron Main Process
          |
      SQLite Database
```

## Getting Started

### Prerequisites

- Node.js
- npm
- Git

### Installation

Clone the repository:

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
```

Navigate to the project directory:

```bash
cd advocate-invoice-system
```

Install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

## Project Status

The frontend interface and initial management modules are under development. Local database integration, invoice processing, PDF generation and other backend features are planned.

## Project Structure

```text
src/
├── components/
├── constants/
├── features/
│   ├── dashboard/
│   ├── advocates/
│   ├── companies/
│   └── invoices/
├── hooks/
├── lib/
├── pages/
├── services/
├── types/
├── utils/
├── App.tsx
└── main.tsx

electron/
├── database/
├── main.ts
└── preload.ts
```

## Development

This project is being developed as an offline desktop solution for advocate invoice and panel management.

---

**AdvocateDesk – Advocate Invoice Management System**