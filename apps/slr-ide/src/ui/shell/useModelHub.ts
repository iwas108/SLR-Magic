'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import type { ModelProfileTestResult } from '@/domain/llm/model-hub-types';
import {
  deleteModelProfile,
  fetchModelProfiles,
  saveModelProfile,
  testDraftModelProfile,
} from './modelHubApi';

export function useModelHub() {
  const [profiles, setProfiles] = useState<ModelProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingProfile, setEditingProfile] = useState<ModelProfile | null>(null);
  const [selectedTestId, setSelectedTestId] = useState('');
  const [draftTestResult, setDraftTestResult] = useState<ModelProfileTestResult | null>(null);

  const loadProfiles = useCallback(async (): Promise<void> => {
    try {
      const list = await fetchModelProfiles();
      if (list) {
        setProfiles(list);
        if (list.length > 0) {
          setSelectedTestId((prev) =>
            prev && list.some((p) => p.id === prev) ? prev : list[0]!.id
          );
        } else {
          setSelectedTestId('');
        }
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  const handleSaveProfile = async (draft: Record<string, unknown>): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await saveModelProfile(draft);
      if (!data.ok || !data.profile) {
        setError(data.error ?? 'Failed to save model profile.');
        return;
      }
      setProfiles(data.profiles ?? []);
      setSelectedTestId(data.profile.id);
      setShowForm(false);
      setEditingProfile(null);
      setMessage(`Saved model profile "${data.profile.label}".`);
    } finally {
      setBusy(false);
    }
  };

  const handleTestDraft = async (draft: Record<string, unknown>): Promise<void> => {
    setBusy(true);
    setError(null);
    setDraftTestResult(null);
    try {
      const data = await testDraftModelProfile(draft);
      if (data.result) setDraftTestResult(data.result);
      else setError(data.error ?? 'Failed to test draft model profile.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteProfile = async (id: string): Promise<void> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const data = await deleteModelProfile(id);
      if (!data.ok) {
        setError(data.error ?? 'Failed to delete model profile.');
        return;
      }
      const next = data.profiles ?? [];
      setProfiles(next);
      setSelectedTestId(next[0]?.id ?? '');
      setMessage('Model profile deleted.');
    } finally {
      setBusy(false);
    }
  };

  return {
    profiles,
    loading,
    busy,
    error,
    message,
    showForm,
    editingProfile,
    selectedTestId,
    draftTestResult,
    setSelectedTestId,
    openCreateForm: () => {
      setEditingProfile(null);
      setShowForm(true);
    },
    openEditForm: (profile: ModelProfile) => {
      setEditingProfile(profile);
      setShowForm(true);
    },
    closeForm: () => {
      setShowForm(false);
      setEditingProfile(null);
    },
    handleSaveProfile,
    handleTestDraft,
    handleDeleteProfile,
  };
}
