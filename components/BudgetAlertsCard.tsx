"use client";

import { NEAR_LIMIT_CHOICES } from "@/lib/budgetAlerts";
import {
  disablePushOnThisDevice,
  enablePushOnThisDevice,
  hasPushOnThisDevice,
  localTimeZone,
  pushSupport,
  sendTestPush,
  type PushSupport,
} from "@/lib/pushClient";
import type { BudgetAlertSettings } from "@/lib/types/types";
import NotificationsRoundedIcon from "@mui/icons-material/NotificationsRounded";
import { Alert, Box, Button, Card, CardContent, Divider, Switch, TextField, Typography } from "@mui/material";
import { useEffect, useState } from "react";

type Props = {
  alerts: BudgetAlertSettings;
  disabled: boolean;
  onSave: (alerts: BudgetAlertSettings) => Promise<void>;
};

type Message = { severity: "success" | "error"; text: string };

/** Settings card for budget push alerts: on or off, the near-limit level, and a test. */
export default function BudgetAlertsCard({ alerts, disabled, onSave }: Props) {
  const [support, setSupport] = useState<PushSupport | null>(null);
  const [deviceOn, setDeviceOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  // Whether this device can get alerts, and whether it's signed up.
  useEffect(() => {
    let live = true;
    void (async () => {
      const found = pushSupport();
      const on = found === "supported" ? await hasPushOnThisDevice().catch(() => false) : false;
      if (!live) return;
      setSupport(found);
      setDeviceOn(on);
    })();
    return () => {
      live = false;
    };
  }, []);

  const isOn = alerts.enabled && deviceOn;
  const canToggle = support === "supported" && !disabled && !busy;

  async function handleToggle(next: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      if (next) {
        // No await before this: iOS shows the permission prompt only during the tap.
        await enablePushOnThisDevice();
        setDeviceOn(true);
        await onSave({ ...alerts, enabled: true, timeZone: localTimeZone() });
        setMessage({ severity: "success", text: "Budget alerts are on for this device." });
      } else {
        await disablePushOnThisDevice();
        setDeviceOn(false);
        await onSave({ ...alerts, enabled: false });
      }
    } catch (err) {
      setMessage({ severity: "error", text: err instanceof Error ? err.message : "Could not change budget alerts." });
    } finally {
      setBusy(false);
    }
  }

  async function handleNearPct(nearPct: number) {
    setMessage(null);
    try {
      await onSave({ ...alerts, nearPct });
    } catch {
      setMessage({ severity: "error", text: "Could not save the alert level." });
    }
  }

  async function handleTest() {
    setBusy(true);
    setMessage(null);
    try {
      await sendTestPush();
      setMessage({ severity: "success", text: "Test alert sent. It should arrive in a few seconds." });
    } catch (err) {
      setMessage({ severity: "error", text: err instanceof Error ? err.message : "Could not send a test alert." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardContent sx={{ p: { xs: 2, md: 2.5 }, "&:last-child": { pb: { xs: 2, md: 2.5 } } }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <Box
            sx={{
              width: 36,
              height: 36,
              borderRadius: 2,
              bgcolor: "#fef2f2",
              color: "#dc2626",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <NotificationsRoundedIcon sx={{ fontSize: 20 }} />
          </Box>
          <Typography variant="body1" sx={{ fontWeight: 700 }}>
            Budget alerts
          </Typography>
        </Box>

        <Divider sx={{ my: 2 }} />

        <Box sx={{ display: "flex", alignItems: "center", gap: 2 }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              Notify me about my budget
            </Typography>
            <Typography variant="body2" color="text.secondary">
              A notification when a category reaches {alerts.nearPct}% of its budget, and again when it goes over. Each
              alert is sent once a month, checked after each sync.
            </Typography>
          </Box>
          <Switch
            checked={isOn}
            disabled={!canToggle}
            onChange={(event) => void handleToggle(event.target.checked)}
            slotProps={{ input: { "aria-label": "Budget alerts" } }}
          />
        </Box>

        {support === "needs-home-screen" && (
          <Alert severity="info" sx={{ mt: 2 }}>
            On iPhone, alerts work in the Home Screen app. In Safari, tap Share, then Add to Home Screen, and open Telos
            from there.
          </Alert>
        )}
        {support === "unsupported" && (
          <Alert severity="info" sx={{ mt: 2 }}>
            This browser can&apos;t show notifications.
          </Alert>
        )}

        {isOn && (
          <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.5, mt: 2 }}>
            <Typography variant="body2" sx={{ flex: 1, minWidth: 160 }}>
              Alert when a category reaches
            </Typography>
            <TextField
              select
              size="small"
              value={alerts.nearPct}
              onChange={(event) => void handleNearPct(Number(event.target.value))}
              disabled={busy || disabled}
              slotProps={{ select: { native: true }, htmlInput: { "aria-label": "Alert level" } }}
              sx={{ width: 96 }}
            >
              {NEAR_LIMIT_CHOICES.map((pct) => (
                <option key={pct} value={pct}>
                  {pct}%
                </option>
              ))}
            </TextField>
            <Button variant="outlined" onClick={() => void handleTest()} disabled={busy}>
              Send a test alert
            </Button>
          </Box>
        )}

        {alerts.enabled && !deviceOn && support === "supported" && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
            Alerts are on for another device. Turn them on here to get them on this one too.
          </Typography>
        )}

        {message && (
          <Alert severity={message.severity} sx={{ mt: 2 }} onClose={() => setMessage(null)}>
            {message.text}
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
