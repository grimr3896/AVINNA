import type { GenerationStatus } from '../../shared/types.ts';

export interface QueuedJobSnapshot {
  id: string;
  userId: string;
  kind?: 'image' | 'video';
  status: GenerationStatus;
  providerId: string | null;
  modelId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  startedAt: string;
  completedAt: string | null;
}

class GenerationQueue {
  private jobs = new Map<string, QueuedJobSnapshot>();

  register(job: QueuedJobSnapshot): void {
    this.jobs.set(job.id, job);
    if (this.jobs.size > 500) {
      const oldestKey = this.jobs.keys().next().value;
      if (oldestKey) this.jobs.delete(oldestKey);
    }
  }

  update(id: string, patch: Partial<QueuedJobSnapshot>): void {
    const existing = this.jobs.get(id);
    if (!existing) return;
    this.jobs.set(id, { ...existing, ...patch });
  }

  get(userId: string, id: string): QueuedJobSnapshot | null {
    const job = this.jobs.get(id);
    if (!job || job.userId !== userId) return null;
    return job;
  }

  list(userId: string): QueuedJobSnapshot[] {
    return Array.from(this.jobs.values())
      .filter((job) => job.userId === userId)
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  }
}

export const generationQueue = new GenerationQueue();
