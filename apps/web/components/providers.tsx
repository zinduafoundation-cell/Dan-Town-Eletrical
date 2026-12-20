"use client";

import { ReactNode } from "react";
import { CartProvider } from "@/components/cart/cart-provider";
import { PendingPaymentReminder } from "@/components/pending-payment-reminder";
import { CompareTray } from "@/components/compare/compare-tray";
import { DatabaseDataRefresh } from "@/components/database-data-refresh";
import { ReceiptEffect } from "@/components/pos/receipt-effect";
import { AuthSessionProvider } from "@/components/auth-session-provider";
import { GlobalEventThemeProvider } from "@/components/global-event-theme-provider";
import type { ActiveEventTheme } from "@/lib/global-event-theme";

export function Providers({ children, theme }: { children: ReactNode; theme: ActiveEventTheme }) {
  return (
    <AuthSessionProvider>
      <CartProvider>
        <GlobalEventThemeProvider theme={theme}>{children}</GlobalEventThemeProvider>
        <DatabaseDataRefresh />
        <PendingPaymentReminder />
        <CompareTray />
        <ReceiptEffect />
      </CartProvider>
    </AuthSessionProvider>
  );
}
