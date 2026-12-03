import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useFocusEffect } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";

export interface TopBarAction {
  key: string;
  label?: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  disabled?: boolean;
  tone?: "default" | "danger";
  accessibilityLabel?: string;
}

export interface TopBarConfig {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  actions?: TopBarAction[];
  minimal?: boolean;
  statusLabel?: string;
  statusColor?: string;
  onStatusPress?: () => void;
}

interface TopBarContextValue {
  config: TopBarConfig;
  setConfig: (config: TopBarConfig) => void;
}

const DEFAULT_CONFIG: TopBarConfig = {
  title: "Noun API",
};

const TopBarContext = createContext<TopBarContextValue | null>(null);

export function TopBarProvider({ children }: { children: React.ReactNode }) {
  const [config, setConfig] = useState<TopBarConfig>(DEFAULT_CONFIG);

  const value = useMemo(() => ({ config, setConfig }), [config]);

  return <TopBarContext.Provider value={value}>{children}</TopBarContext.Provider>;
}

export function useTopBarState(): TopBarConfig {
  const ctx = useContext(TopBarContext);
  if (!ctx) {
    throw new Error("useTopBarState must be used inside TopBarProvider");
  }
  return ctx.config;
}

/**
 * Registers the active screen's persistent top bar configuration whenever focused.
 */
export function useTopBarConfig(
  factory: () => TopBarConfig,
  deps: React.DependencyList
): void {
  const ctx = useContext(TopBarContext);
  if (!ctx) {
    throw new Error("useTopBarConfig must be used inside TopBarProvider");
  }
  const { setConfig } = ctx;

  useFocusEffect(
    useCallback(() => {
      setConfig(factory());
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [setConfig, ...deps])
  );
}
