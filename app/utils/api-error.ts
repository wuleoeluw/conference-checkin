interface FetchErrorLike {
  data?: {
    statusMessage?: string
    message?: string
  }
}

export function readableApiError(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    const fetchError = error as FetchErrorLike
    return (
      fetchError.data?.statusMessage ||
      fetchError.data?.message ||
      (error instanceof Error ? error.message : fallback)
    )
  }
  return fallback
}
