'use client';

import { useEffect, useState } from 'react';
import { toast } from '@/ui/components/Sonner';
import type {
  ApiModelSnapshot,
  ConnectionTestRecord,
  ModelPrice,
  ModelSpec,
} from '@/domain/screening/types';
import {
  fetchSystemModelsSnapshot,
  refreshGoogleModels,
  runGeminiConnectionTest,
} from './modelsSettingsApi';

export function useModelsSettings() {
  const [subTab, setSubTab] = useState<'hub' | 'gemini'>('hub');
  const [specs, setSpecs] = useState<ModelSpec[]>([]);
  const [prices, setPrices] = useState<ModelPrice[]>([]);
  const [apiModels, setApiModels] = useState<ApiModelSnapshot[]>([]);
  const [recentTests, setRecentTests] = useState<ConnectionTestRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [workerOnline, setWorkerOnline] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [testTier, setTestTier] = useState<'standard' | 'flex'>('standard');
  const [selectedModelId, setSelectedModelId] = useState<string>('');
  const [editingModelId, setEditingModelId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{ ok: boolean; stage?: string | null; message: string } | null>(null);

  const loadData = async (): Promise<void> => {
    try {
      const snap = await fetchSystemModelsSnapshot();
      setSpecs(snap.specs);
      setPrices(snap.prices);
      setApiModels(snap.apiModels);
      setRecentTests(snap.recentTests);
      setWorkerOnline(snap.workerOnline);
      if (snap.specs.length > 0) {
        setSelectedModelId((prev) => prev || snap.specs[0]!.modelId);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleRefreshModels = async (): Promise<void> => {
    setRefreshBusy(true);
    try {
      const res = await refreshGoogleModels();
      if (res.ok) await loadData();
      else toast.error(`Failed to refresh models: ${res.error ?? 'Unknown error'}`);
    } finally {
      setRefreshBusy(false);
    }
  };

  const handleRunTest = async (): Promise<void> => {
    setTestBusy(true);
    setTestResult(null);
    try {
      setTestResult(await runGeminiConnectionTest(selectedModelId, testTier));
      await loadData();
    } catch (err: unknown) {
      setTestResult({
        ok: false,
        stage: 'network',
        message: err instanceof Error ? err.message : 'Network error connecting to Gemini test API.',
      });
    } finally {
      setTestBusy(false);
    }
  };

  return {
    subTab, setSubTab,
    specs, prices, apiModels, recentTests,
    loading, workerOnline, testBusy, refreshBusy,
    confirmOpen, setConfirmOpen,
    testTier, setTestTier,
    selectedModelId, setSelectedModelId,
    editingModelId, setEditingModelId,
    testResult,
    loadData,
    handleRefreshModels,
    handleRunTest,
  };
}
