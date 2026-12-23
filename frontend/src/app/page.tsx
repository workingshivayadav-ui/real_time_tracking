'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { getStoredToken, getStoredUser } from '@/lib/api';

export default function HomePage() {
  const router = useRouter();

  useEffect(() => {
    const token = getStoredToken();
    const user = getStoredUser();
    if (!token || !user) {
      router.replace('/login');
      return;
    }
    router.replace(user.role === 'DRIVER' ? '/driver' : '/dispatch');
  }, [router]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8f9fa] text-xs text-zinc-500">
      Loading...
    </div>
  );
}
