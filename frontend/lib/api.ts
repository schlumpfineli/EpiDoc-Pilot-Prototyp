/**
 * API Client für Backend-Kommunikation
 * Verwendet fetch mit TypeScript-Typen
 */

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000/api';

// Debug: Zeige API-URL nur in Development
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  console.log('API Base URL:', API_BASE_URL);
  console.log('NEXT_PUBLIC_API_URL env:', process.env.NEXT_PUBLIC_API_URL);
}

export interface ApiError {
  message: string;
  errors?: Record<string, string[]>;
}

export class ApiClient {
  private baseUrl: string;
  private token: string | null = null;

  constructor(baseUrl: string = API_BASE_URL) {
    this.baseUrl = baseUrl;
    if (typeof window !== 'undefined') {
      this.token = localStorage.getItem('auth_token');
    }
  }

  setToken(token: string | null) {
    this.token = token;
    if (token && typeof window !== 'undefined') {
      localStorage.setItem('auth_token', token);
    } else if (typeof window !== 'undefined') {
      localStorage.removeItem('auth_token');
    }
  }

  getToken(): string | null {
    if (typeof window !== 'undefined' && !this.token) {
      this.token = localStorage.getItem('auth_token');
    }
    return this.token;
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      ...(options.headers as Record<string, string>),
    };

    if (this.token) {
      headers['Authorization'] = `Bearer ${this.token}`;
    }

    // Debug-Logging für API-Requests (nur in Development)
    if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
      console.log(`[API] ${options.method || 'GET'} ${url}`, {
        hasToken: !!this.token,
        headers: Object.keys(headers),
      });
    }

    // Timeout für API-Requests (10 Sekunden)
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const method = options.method || 'GET';
      const response = await fetch(url, {
        ...options,
        method,
        headers,
        signal: controller.signal,
        ...(method === 'GET' && { cache: 'no-store' as RequestCache }),
      });
      clearTimeout(timeoutId);

      // Debug-Logging für Response (nur in Development)
      if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
        console.log(`[API] Response ${response.status} for ${url}`, {
          ok: response.ok,
          statusText: response.statusText,
        });
      }

      if (!response.ok) {
        let error: ApiError;
        try {
          const errorData = await response.json();
          error = errorData;
          // Wenn Validierungsfehler vorhanden sind, formatieren wir sie
          if (error.errors) {
            const errorMessages = Object.entries(error.errors)
              .map(([field, messages]) => `${field}: ${Array.isArray(messages) ? messages.join(', ') : messages}`)
              .join('; ');
            error.message = error.message ? `${error.message} - ${errorMessages}` : errorMessages;
          }
          if (!error.message) {
            error.message = `HTTP ${response.status}: ${response.statusText || 'Ein Fehler ist aufgetreten'}`;
          }
        } catch {
          error = {
            message: `HTTP ${response.status}: ${response.statusText || 'Ein Fehler ist aufgetreten'}`,
          };
        }
        
        // Debug-Logging für Fehler (nur in Development)
        if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
          console.warn(`[API] Error for ${url}:`, error.message, error);
        }
        
        throw error;
      }

      return response.json();
    } catch (error) {
      clearTimeout(timeoutId);
      
      // ApiError-Objekte (von !response.ok oben geworfen) direkt weiterleiten
      if (error && typeof error === 'object' && 'message' in error && !(error instanceof Error)) {
        throw error;
      }
      
      // Wenn Request abgebrochen wurde (Timeout)
      if (error instanceof Error && error.name === 'AbortError') {
        const timeoutError: ApiError = {
          message: 'Request timeout: Die API-Antwort hat zu lange gedauert. Bitte prüfen Sie Ihre Internetverbindung und die API-Konfiguration.',
        };
        if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
          console.error(`[API] Timeout for ${url}`);
        }
        throw timeoutError;
      }
      
      // Network-Fehler (CORS, Verbindung, etc.)
      if (error instanceof TypeError) {
        const networkError: ApiError = {
          message: 'Netzwerkfehler: Konnte nicht mit dem Server verbinden. Bitte prüfen Sie Ihre Internetverbindung.',
        };
        if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
          console.error(`[API] Network error for ${url}:`, error);
        }
        throw networkError;
      }
      
      // Andere Fehler mit nützlicher Fehlermeldung weiterwerfen
      if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
        console.error(`[API] Unknown error for ${url}:`, error);
      }
      const fallbackMessage =
        error && typeof error === 'object' && 'message' in error && typeof (error as { message?: unknown }).message === 'string'
          ? (error as { message: string }).message
          : 'Ein unbekannter Fehler ist aufgetreten. Bitte versuchen Sie es erneut.';
      const fallbackError: ApiError = {
        message: fallbackMessage,
      };
      throw fallbackError;
    }
  }

  async get<T>(endpoint: string): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET' });
  }

  async post<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async put<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async patch<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async delete<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: 'DELETE',
      body: data ? JSON.stringify(data) : undefined,
    });
  }
}

export const apiClient = new ApiClient();

// API Types
// Pilot: Kein Klartext-Name, Anzeige nur als User-ID (display_name)
export interface User {
  id: number;
  display_name: string;
  email: string;
  role: 'patient' | 'relative';
  created_at: string;
  updated_at: string;
}

export interface AuthResponse {
  user: User;
  token: string;
  persist_session?: boolean;
}

export interface ForgotPasswordResponse {
  message: string;
  reset_url?: string;
}

export interface Befinden {
  id: number;
  user_id: number;
  date: string;
  category_id?: string | null; // Optional: 'core', 'optional', 'custom', or null
  symptom_id: string;
  time_of_day: 'morning' | 'noon' | 'evening';
  rating?: number | null; // Optional für Beobachtungen
  questions?: Record<string, unknown>;
  observation?: string | null; // Für Beobachtungen ohne Skala
  created_at: string;
  updated_at: string;
}

export interface Seizure {
  id: number;
  user_id: number;
  date: string;
  time?: string | null;
  type?: string[];
  custom_type?: string;
  felt_before?: string;
  felt_symptoms?: string;
  seizure_count: number;
  duration_minutes?: number;
  duration_seconds?: number;
  after_effects?: string[];
  custom_after_effects?: string;
  triggers?: string[];
  custom_triggers?: string;
  emergency_med: boolean;
  emergency_med_name?: string;
  video_path?: string;
  created_at: string;
  updated_at: string;
}

export type SeizureCustomOptionKind = 'after_effect' | 'trigger';

/** Selbst eingetragene Auffälligkeit oder Auslöser, die in der Auswahlliste oben steht */
export interface SeizureCustomOption {
  id: number;
  label: string;
}

export interface SeizureCustomOptions {
  after_effects: SeizureCustomOption[];
  triggers: SeizureCustomOption[];
}

export interface JournalEntry {
  id: number;
  user_id: number;
  body: string;
  created_at: string;
  updated_at: string;
}

export interface Medication {
  id: number;
  user_id: number;
  name: string;
  dose?: string | null;
  frequency?: string | null;
  time_of_day?: string[] | null;
  notes?: string | null;
  prescribed_since?: string | null;
  active: boolean;
  discontinued_at?: string | null;
  discontinuation_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserProfile {
  id: number;
  display_name: string;
  email: string;
  role: 'patient' | 'relative';
  disease?: string | null;
  diagnoses?: Array<{
    type: string;
    diagnosis_date?: string | null;
    comment?: string | null;
  }>;
  doctors?: Array<{
    name: string;
    specialty?: string;
    phone?: string;
    email?: string;
  }>;
  clinics?: Array<{
    name: string;
    phone?: string;
    address?: string;
  }>;
  pharmacies?: Array<{
    name: string;
    phone?: string;
    address?: string;
  }>;
  emergency_contact?: {
    name: string;
    phone?: string;
    relationship?: string;
  };
  last_login_at?: string;
  created_at: string;
  updated_at: string;
}

export interface ExportData {
  exported_at: string;
  app: 'EpiDoc';
  user?: User;
  profile?: UserProfile;
  befinden?: Befinden[];
  seizures?: Seizure[];
  journal_entries?: JournalEntry[];
}

// API Functions
export const authApi = {
  register: async (data: {
    email: string;
    role: 'patient' | 'relative';
    password: string;
    privacy_accepted: true;
    health_data_consent: true;
    persist_session?: boolean;
  }): Promise<AuthResponse> => {
    return apiClient.post<AuthResponse>('/register', data);
  },

  login: async (data: {
    email: string;
    password: string;
    persist_session?: boolean;
  }): Promise<AuthResponse> => {
    return apiClient.post<AuthResponse>('/login', data);
  },

  updateSessionPreference: async (data: {
    persist_session: boolean;
  }): Promise<{ message: string; token: string; persist_session: boolean }> => {
    return apiClient.put<{ message: string; token: string; persist_session: boolean }>(
      '/user/session-preference',
      data
    );
  },

  getUser: async (): Promise<{ user: User }> => {
    return apiClient.get<{ user: User }>('/user');
  },

  // Passwort-Reset (Prototyp): Backend-Endpunkte müssen existieren, sonst kommt 404 zur Laufzeit.
  forgotPassword: async (data: { email: string }): Promise<ForgotPasswordResponse> => {
    return apiClient.post<ForgotPasswordResponse>('/forgot-password', data);
  },

  resetPassword: async (data: {
    email: string;
    token: string;
    password: string;
    password_confirmation: string;
  }): Promise<{ message: string }> => {
    return apiClient.post<{ message: string }>('/reset-password', data);
  },

  logout: async (): Promise<{ message: string }> => {
    return apiClient.post<{ message: string }>('/logout');
  },
};

export const befindenApi = {
  getAll: async (params?: {
    date?: string;
    start_date?: string;
    end_date?: string;
    category_id?: string;
  }): Promise<{ data: Befinden[] }> => {
    const query = new URLSearchParams(
      params as Record<string, string>
    ).toString();
    return apiClient.get<{ data: Befinden[] }>(
      `/befinden${query ? `?${query}` : ''}`
    );
  },

  getOne: async (id: number): Promise<{ data: Befinden }> => {
    return apiClient.get<{ data: Befinden }>(`/befinden/${id}`);
  },

  create: async (data: Omit<Befinden, 'id' | 'user_id' | 'created_at' | 'updated_at'>): Promise<{ message: string; data: Befinden }> => {
    return apiClient.post<{ message: string; data: Befinden }>('/befinden', data);
  },

  update: async (id: number, data: Partial<Befinden>): Promise<{ message: string; data: Befinden }> => {
    return apiClient.put<{ message: string; data: Befinden }>(`/befinden/${id}`, data);
  },

  delete: async (id: number): Promise<{ message: string }> => {
    return apiClient.delete<{ message: string }>(`/befinden/${id}`);
  },

  getCustomLabels: async (): Promise<{ data: Record<string, string> }> => {
    return apiClient.get<{ data: Record<string, string> }>('/befinden/custom-labels');
  },
};

export const seizureApi = {
  getAll: async (params?: {
    date?: string;
    start_date?: string;
    end_date?: string;
  }): Promise<{ data: Seizure[] }> => {
    const query = new URLSearchParams(
      params as Record<string, string>
    ).toString();
    return apiClient.get<{ data: Seizure[] }>(
      `/seizures${query ? `?${query}` : ''}`
    );
  },

  getOne: async (id: number): Promise<{ data: Seizure }> => {
    return apiClient.get<{ data: Seizure }>(`/seizures/${id}`);
  },

  create: async (data: Omit<Seizure, 'id' | 'user_id' | 'created_at' | 'updated_at'>): Promise<{ message: string; data: Seizure }> => {
    return apiClient.post<{ message: string; data: Seizure }>('/seizures', data);
  },

  update: async (id: number, data: Partial<Seizure>): Promise<{ message: string; data: Seizure }> => {
    return apiClient.put<{ message: string; data: Seizure }>(`/seizures/${id}`, data);
  },

  delete: async (id: number): Promise<{ message: string }> => {
    return apiClient.delete<{ message: string }>(`/seizures/${id}`);
  },
};

export const seizureOptionApi = {
  getAll: async (): Promise<{ data: SeizureCustomOptions }> => {
    return apiClient.get<{ data: SeizureCustomOptions }>('/seizure-options');
  },

  add: async (data: {
    kind: SeizureCustomOptionKind;
    labels: string[];
  }): Promise<{ message: string; data: SeizureCustomOptions }> => {
    return apiClient.post<{ message: string; data: SeizureCustomOptions }>('/seizure-options', data);
  },

  remove: async (id: number): Promise<{ message: string; data: SeizureCustomOptions }> => {
    return apiClient.delete<{ message: string; data: SeizureCustomOptions }>(`/seizure-options/${id}`);
  },
};

export const journalApi = {
  getAll: async (): Promise<{ data: JournalEntry[] }> => {
    return apiClient.get<{ data: JournalEntry[] }>('/journal-entries');
  },

  getOne: async (id: number): Promise<{ data: JournalEntry }> => {
    return apiClient.get<{ data: JournalEntry }>(`/journal-entries/${id}`);
  },

  create: async (data: { body: string }): Promise<{ message: string; data: JournalEntry }> => {
    return apiClient.post<{ message: string; data: JournalEntry }>('/journal-entries', data);
  },

  update: async (id: number, data: { body: string }): Promise<{ message: string; data: JournalEntry }> => {
    return apiClient.put<{ message: string; data: JournalEntry }>(`/journal-entries/${id}`, data);
  },

  delete: async (id: number): Promise<{ message: string }> => {
    return apiClient.delete<{ message: string }>(`/journal-entries/${id}`);
  },
};

export const medicationApi = {
  getAll: async (params?: { active?: boolean }): Promise<{ data: Medication[] }> => {
    const query = params ? new URLSearchParams(
      Object.entries(params)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, String(v)])
    ).toString() : '';
    return apiClient.get<{ data: Medication[] }>(
      `/medications${query ? `?${query}` : ''}`
    );
  },

  getOne: async (id: number): Promise<{ data: Medication }> => {
    return apiClient.get<{ data: Medication }>(`/medications/${id}`);
  },

  create: async (data: Omit<Medication, 'id' | 'user_id' | 'created_at' | 'updated_at'>): Promise<{ message: string; data: Medication }> => {
    return apiClient.post<{ message: string; data: Medication }>('/medications', data);
  },

  update: async (id: number, data: Partial<Medication>): Promise<{ message: string; data: Medication }> => {
    return apiClient.put<{ message: string; data: Medication }>(`/medications/${id}`, data);
  },

  delete: async (id: number): Promise<{ message: string }> => {
    return apiClient.delete<{ message: string }>(`/medications/${id}`);
  },
};

export const profileApi = {
  update: async (data: Partial<UserProfile>): Promise<{ message: string; user: UserProfile }> => {
    return apiClient.put<{ message: string; user: UserProfile }>('/user/profile', data);
  },

  exportData: async (): Promise<ExportData> => {
    // Wichtig: Der Backend-Export-Endpunkt existiert aktuell nicht, daher bündeln wir die existierenden APIs im Client.
    // Falls einzelne Endpunkte fehlen/fehlschlagen, exportieren wir den Rest trotzdem.
    const exported_at = new Date().toISOString();

    const safe = async <T>(fn: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await fn();
      } catch {
        return undefined;
      }
    };

    const userResp = await safe(() => authApi.getUser());

    const befindenResp = await safe(() => befindenApi.getAll());
    const seizuresResp = await safe(() => seizureApi.getAll());
    const journalResp = await safe(() => journalApi.getAll());

    return {
      exported_at,
      app: 'EpiDoc',
      user: userResp?.user,
      profile: userResp?.user,
      befinden: befindenResp?.data ?? [],
      seizures: seizuresResp?.data ?? [],
      journal_entries: journalResp?.data ?? [],
    };
  },

  changePassword: async (data: {
    current_password: string;
    new_password: string;
    new_password_confirmation: string;
  }): Promise<{ message: string }> => {
    return apiClient.put<{ message: string }>('/user/password', data);
  },

  delete: async (password: string): Promise<{ message: string }> => {
    return apiClient.delete<{ message: string }>('/user', { password });
  },
};

export interface FeedbackData {
  type: 'bug' | 'improvement' | 'other';
  message: string;
  page_url?: string;
}

export interface Feedback {
  id: number;
  user_id: number;
  type: 'bug' | 'improvement' | 'other';
  message: string;
  page_url?: string;
  user_agent?: string;
  created_at: string;
  updated_at: string;
}

export const feedbackApi = {
  sendFeedback: async (data: FeedbackData): Promise<{ message: string; data: Feedback }> => {
    return apiClient.post<{ message: string; data: Feedback }>('/feedback', {
      ...data,
      page_url: data.page_url || (typeof window !== 'undefined' ? window.location.href : undefined),
    });
  },
};

// Session & Analytics Tracking (Nutzungsstatistik für Admin)
export const sessionApi = {
  start: async (): Promise<{ message: string; session_id: number }> => {
    return apiClient.post<{ message: string; session_id: number }>('/session/start');
  },

  end: async (payload?: { session_id?: number; duration_seconds?: number }): Promise<{ message: string }> => {
    return apiClient.post<{ message: string }>('/session/end', payload ?? {});
  },

  /** Beim Schließen/Tab-Wechsel: sendet Session-Ende mit Dauer (fetch keepalive, damit Request beim Unload noch rausgeht). */
  endWithKeepalive: (durationSeconds: number, sessionId?: number) => {
    if (typeof window === 'undefined') return;
    const token = apiClient.getToken?.() ?? localStorage.getItem('auth_token');
    if (!token) return;
    const url = `${API_BASE_URL}/session/end`;
    const body = JSON.stringify(
      sessionId != null ? { duration_seconds: durationSeconds, session_id: sessionId } : { duration_seconds: durationSeconds }
    );
    fetch(url, {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${token}` },
      keepalive: true,
    }).catch(() => {});
  },

  pageView: async (path: string): Promise<{ message: string }> => {
    return apiClient.post<{ message: string }>('/session/page-view', { path });
  },
};

