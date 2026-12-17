export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { logResolvedPdfRootOnce } = await import(
      '@/application/use-cases/pdf-storage-config'
    );
    logResolvedPdfRootOnce('Web');
  }
}
