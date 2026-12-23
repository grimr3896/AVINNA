import type { ProviderSlug } from '../../shared/types.ts';

interface QuotaWindowState {
  exhaustedUntilMs: number;
  reason: string;
  requestCountToday: number;
  dayKey: string;
}

class QuotaManager {
  private states = new Map<ProviderSlug, QuotaWindowState>();

  private currentDayKey(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private getOrInit(providerId: ProviderSlug): QuotaWindowState {
    const today = this.currentDayKey();
    const existing = this.states.get(providerId);
    if (!existing || existing.dayKey !== today) {
      const fresh: QuotaWindowState = {
        exhaustedUntilMs: 0,
        reason: '',
        requestCountToday: 0,
        dayKey: today,
      };
      this.states.set(providerId, fresh);
      return fresh;
    }
    return existing;
  }

  recordRequest(providerId: ProviderSlug): void {
    const state = this.getOrInit(providerId);
    state.requestCountToday += 1;
  }

  markQuotaExhausted(providerId: ProviderSlug, retryAfterSeconds = 3600, reason = 'Free-tier quota reached'): void {
    const state = this.getOrInit(providerId);
    state.exhaustedUntilMs = Date.now() + Math.max(60, retryAfterSeconds) * 1000;
    state.reason = reason;
  }

  isQuotaAvailable(providerId: ProviderSlug): boolean {
    const state = this.getOrInit(providerId);
    return Date.now() >= state.exhaustedUntilMs;
  }

  getResetIso(providerId: ProviderSlug): string | null {
    const state = this.getOrInit(providerId);
    if (Date.now() >= state.exhaustedUntilMs) return null;
    return new Date(state.exhaustedUntilMs).toISOString();
  }

  getDailyCount(providerId: ProviderSlug): number {
    return this.getOrInit(providerId).requestCountToday;
  }

  resetForTesting(): void {
    this.states.clear();
  }
}

export const quotaManager = new QuotaManager();
