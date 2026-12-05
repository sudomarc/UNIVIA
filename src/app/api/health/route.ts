// Health check endpoint for Vercel deployment verification
// Returns 200 OK if the application is healthy

import { NextResponse } from 'next/server';

export const runtime = 'edge';

export async function GET() {
  // Basic health check - can be extended with database connectivity, etc.
  return NextResponse.json(
    {
      status: 'ok',
      timestamp: new Date().toISOString(),
      version: process.env.npm_package_version || '0.1.0',
      environment: process.env.NODE_ENV || 'development',
    },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );
}