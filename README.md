# StudyHub – AI-Powered Study Assistant

## Overview
StudyHub is a Progressive Web App that combines AI (OpenAI) with a comprehensive study toolkit: practice papers, flashcards, error analysis, goal tracking, timetable, social features, and gamification. Built with Supabase for backend and PWA for offline capability.

## Features
- User accounts (email/Google)
- AI-generated practice papers (topic/difficulty)
- Document upload → AI notes extraction
- Answer marking & error classification
- Flashcards with spaced repetition
- Performance dashboard & weak topic detection
- Goal tracking (score, time, topic)
- Timetable builder with AI optimization
- Social: friends, encrypted messaging, study rooms
- Gamification: quests, leaderboards, streaks, badges
- Full theming & customization
- PWA (installable, offline)

## Setup

### Prerequisites
- Node.js (for local dev, optional)
- Supabase account (free tier)
- OpenAI API key (users provide their own)

### Step 1: Create Supabase Project
1. Go to [supabase.com](https://supabase.com) and create a new project.
2. Note your project URL and anon key.
3. Run the SQL migration in `supabase/migrations/001_initial.sql` in the Supabase SQL Editor.

### Step 2: Configure Edge Functions
- Install Supabase CLI and deploy the Edge Function in `edge-functions/openai-proxy`.
- Set environment variable `OPENAI_API_KEY` in Supabase (optional, but the user's own key will override).

### Step 3: Frontend Hosting
- Replace `supabaseUrl` and `supabaseAnonKey` in `config.js` with your project details.
- Upload all frontend files to any static host (Netlify, Vercel, etc.).
- Ensure service worker and manifest are served at root.

### Step 4: OAuth (Google)
- Enable Google Auth in Supabase Auth settings.
- Add redirect URL to your app.

### Step 5: First Run
- Open the app URL.
- Register/Login.
- Onboarding tour guides you through features.
- Enter your OpenAI API key in Config.

## File Structure
See code files provided.

## License
MIT