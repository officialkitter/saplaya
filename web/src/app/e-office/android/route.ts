import { NextResponse } from 'next/server';
import { EOFFICE_ANDROID_APK } from '@/eoffice/downloads';

/** Short, permanent download link for the e-Office Android app. */
export function GET() {
  return NextResponse.redirect(EOFFICE_ANDROID_APK, { status: 302, headers: { 'Cache-Control': 'no-store' } });
}
