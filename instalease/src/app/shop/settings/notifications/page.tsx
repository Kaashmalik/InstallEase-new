'use client';

import { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase/client';
import { useAuthStore } from '@/store/auth-store';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import Link from 'next/link';

interface NotificationSettings {
  setting_id: string;
  shop_id: string;
  // WhatsApp
  whatsapp_enabled: boolean;
  whatsapp_phone_number: string | null;
  // SMS
  sms_enabled: boolean;
  sms_provider: string | null;
  sms_sender_id: string | null;
  // Email
  email_enabled: boolean;
  email_from_name: string | null;
  email_from_address: string | null;
  // Reminders
  reminder_days_before: number;
  reminder_days_after: number[];
  auto_late_fee: boolean;
  late_fee_percentage: number;
  late_fee_grace_days: number;
  // Harvest plans (one installment every 6 months)
  harvest_reminder_days_before: number[];
  harvest_reminder_days_after: number[];
  harvest_grace_days: number;
}

/** Day choices for harvest reminders (database allows 1–90 before, 1–120 after, up to 5 each). */
const HARVEST_BEFORE_CHOICES = [45, 30, 15, 7, 3, 1];
const HARVEST_AFTER_CHOICES = [7, 15, 30, 45, 60];

function DayChoices({ label, help, choices, value, onChange, unit }: {
  label: string; help: string; choices: number[]; value: number[]; onChange: (days: number[]) => void; unit: string;
}) {
  return (
    <fieldset>
      <legend className="mb-2 block text-sm font-medium text-gray-700">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {choices.map((day) => (
          <label key={day} className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 hover:bg-gray-50">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={value.includes(day)}
              disabled={!value.includes(day) && value.length >= 5}
              onChange={(e) => onChange(e.target.checked
                ? [...value, day].sort((a, b) => b - a)
                : value.filter((d) => d !== day))}
            />
            <span className="text-sm">{day} day{day > 1 ? 's' : ''} {unit}</span>
          </label>
        ))}
      </div>
      <p className="mt-1 text-xs text-gray-500">{help}</p>
    </fieldset>
  );
}

/**
 * Provider API keys live in a server-only store. The browser sets or clears a
 * key through `set_notification_credential` and learns only whether one is
 * configured (`notification_credentials_status`); it never reads a key back.
 */
const SETTINGS_COLUMNS = [
  'setting_id', 'shop_id',
  'whatsapp_enabled', 'whatsapp_phone_number',
  'sms_enabled', 'sms_provider', 'sms_sender_id',
  'email_enabled', 'email_from_name', 'email_from_address',
  'reminder_days_before', 'reminder_days_after', 'auto_late_fee', 'late_fee_percentage',
  'late_fee_grace_days', 'harvest_reminder_days_before', 'harvest_reminder_days_after', 'harvest_grace_days',
].join(', ');

interface CredentialStatus {
  whatsapp_configured: boolean;
  sms_configured: boolean;
}

type CredentialChannel = 'whatsapp' | 'sms';

/** New keys typed by the user; empty means "keep the stored key". */
const EMPTY_KEYS: Record<CredentialChannel, string> = { whatsapp: '', sms: '' };

async function setCredential(shopId: string, channel: CredentialChannel, secret: string | null) {
  const { error } = await supabase.rpc('set_notification_credential', {
    p_shop_id: shopId,
    p_channel: channel,
    p_secret: secret,
  });
  if (error) throw error;
}

const defaultSettings: Partial<NotificationSettings> = {
  whatsapp_enabled: false,
  whatsapp_phone_number: '',
  sms_enabled: false,
  sms_provider: null,
  sms_sender_id: '',
  email_enabled: true,
  email_from_name: '',
  email_from_address: '',
  reminder_days_before: 3,
  reminder_days_after: [1, 3, 7, 14],
  auto_late_fee: true,
  late_fee_percentage: 5,
  late_fee_grace_days: 3,
  harvest_reminder_days_before: [30, 7, 1],
  harvest_reminder_days_after: [7, 15, 30],
  harvest_grace_days: 15,
};

export default function NotificationSettingsPage() {
  const { user, profile, loading, initialized } = useAuthStore();
  const router = useRouter();
  
  // Local edits overlay the loaded values until saved.
  const [settingsDraft, setSettings] = useState<NotificationSettings | null>(null);
  const [newKeys, setNewKeys] = useState(EMPTY_KEYS);
  const [saving, setSaving] = useState(false);
  const queryClient = useQueryClient();

  const canManageSettings = profile?.role === 'super_admin' || 
                           profile?.role === 'admin' || 
                           profile?.role === 'shop_owner';

  // Load the shop's notification settings, creating defaults on first visit.
  const shopId = profile?.shop_id ?? null;
  const { data: loadedSettings = null, isLoading } = useQuery({
    queryKey: ['notification-settings', shopId],
    enabled: !!shopId && canManageSettings,
    staleTime: Infinity,
    queryFn: async (): Promise<NotificationSettings> => {
      const { data, error } = await supabase
        .from('notification_settings')
        .select(SETTINGS_COLUMNS)
        .eq('shop_id', shopId as string)
        .maybeSingle<NotificationSettings>();
      if (error) throw error;
      if (data) return data;

      const { data: newSettings, error: createError } = await supabase
        .from('notification_settings')
        .insert({ shop_id: shopId, ...defaultSettings })
        .select(SETTINGS_COLUMNS)
        .single<NotificationSettings>();
      if (createError) throw createError;
      return newSettings;
    },
  });
  const { data: credentialStatus } = useQuery({
    queryKey: ['notification-credentials-status', shopId],
    enabled: !!shopId && canManageSettings && !!loadedSettings,
    queryFn: async (): Promise<CredentialStatus> => {
      const { data, error } = await supabase
        .rpc('notification_credentials_status', { p_shop_id: shopId as string })
        .maybeSingle<CredentialStatus>();
      if (error) throw error;
      return data ?? { whatsapp_configured: false, sms_configured: false };
    },
  });
  const settings = settingsDraft ?? loadedSettings;
  const loadingSettings = !shopId || isLoading;

  useEffect(() => {
    if (initialized && !loading) {
      if (!user) {
        router.push('/auth/login');
        return;
      }
      if (!profile?.shop_id && profile?.role !== 'super_admin') {
        router.push('/dashboard');
        return;
      }
      if (!canManageSettings) {
        router.push('/dashboard');
      }
    }
  }, [user, profile, loading, initialized, router, canManageSettings]);

  const handleSave = async () => {
    if (!settings || !profile?.shop_id) return;
    
    setSaving(true);
    try {
      const { error } = await supabase
        .from('notification_settings')
        .update({
          whatsapp_enabled: settings.whatsapp_enabled,
          whatsapp_phone_number: settings.whatsapp_phone_number || null,
          sms_enabled: settings.sms_enabled,
          sms_provider: settings.sms_provider || null,
          sms_sender_id: settings.sms_sender_id || null,
          email_enabled: settings.email_enabled,
          email_from_name: settings.email_from_name || null,
          email_from_address: settings.email_from_address || null,
          reminder_days_before: settings.reminder_days_before,
          reminder_days_after: settings.reminder_days_after,
          auto_late_fee: settings.auto_late_fee,
          late_fee_percentage: settings.late_fee_percentage,
          late_fee_grace_days: settings.late_fee_grace_days,
          harvest_reminder_days_before: settings.harvest_reminder_days_before,
          harvest_reminder_days_after: settings.harvest_reminder_days_after,
          harvest_grace_days: settings.harvest_grace_days,
        })
        .eq('shop_id', profile.shop_id);

      if (error) throw error;

      // Keys are sent only when replaced; blank inputs keep the stored key.
      for (const channel of Object.keys(newKeys) as CredentialChannel[]) {
        const secret = newKeys[channel].trim();
        if (secret) await setCredential(profile.shop_id, channel, secret);
      }

      setNewKeys(EMPTY_KEYS);
      await queryClient.invalidateQueries({ queryKey: ['notification-credentials-status', shopId] });
      alert('Settings saved successfully!');
    } catch (error: unknown) {
      const err = error as { message?: string };
      console.error('Error saving settings:', error);
      alert(`Error: ${err.message || 'Failed to save settings'}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveKey = async (channel: CredentialChannel) => {
    if (!profile?.shop_id || !confirm('Remove the saved key? Messages on this channel will stop until a new key is saved.')) return;
    try {
      await setCredential(profile.shop_id, channel, null);
      await queryClient.invalidateQueries({ queryKey: ['notification-credentials-status', shopId] });
    } catch (error: unknown) {
      console.error('Error removing key:', error);
      alert('Failed to remove the key');
    }
  };

  const updateSetting = <K extends keyof NotificationSettings>(
    key: K, 
    value: NotificationSettings[K]
  ) => {
    if (!settings) return;
    setSettings({ ...settings, [key]: value });
  };

  if (loading || !initialized || loadingSettings) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  if (!user || !canManageSettings) {
    return null;
  }

  return (
    <div className="min-h-screen bg-gray-50 py-8 px-4">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <Link href="/dashboard" className="text-blue-600 hover:underline text-sm">
              ← Back to Dashboard
            </Link>
            <h1 className="text-2xl font-bold text-gray-900 mt-2">Notification Settings</h1>
            <p className="text-gray-600">Configure WhatsApp, SMS, and Email notifications</p>
          </div>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : '💾 Save Settings'}
          </Button>
        </div>

        {/* WhatsApp Settings */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <span className="text-2xl">📱</span> WhatsApp Notifications
                </CardTitle>
                <CardDescription>
                  Send payment reminders via WhatsApp Business API
                </CardDescription>
              </div>
              <Switch
                checked={settings?.whatsapp_enabled || false}
                onCheckedChange={(checked) => updateSetting('whatsapp_enabled', checked)}
              />
            </div>
          </CardHeader>
          {settings?.whatsapp_enabled && (
            <CardContent className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  WhatsApp Business API Key
                </label>
                <Input
                  type="password"
                  autoComplete="off"
                  value={newKeys.whatsapp}
                  onChange={(e) => setNewKeys({ ...newKeys, whatsapp: e.target.value })}
                  placeholder={credentialStatus?.whatsapp_configured
                    ? 'Key saved — enter a new key to replace it'
                    : 'Enter your WhatsApp API key'}
                />
                {credentialStatus?.whatsapp_configured && (
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto px-0 text-xs text-red-600"
                    onClick={() => handleRemoveKey('whatsapp')}
                  >
                    Remove saved key
                  </Button>
                )}
                <p className="text-xs text-gray-500 mt-1">
                  Get your API key from WhatsApp Business Platform or providers like Twilio, MessageBird
                </p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  WhatsApp Phone Number
                </label>
                <Input
                  value={settings.whatsapp_phone_number || ''}
                  onChange={(e) => updateSetting('whatsapp_phone_number', e.target.value)}
                  placeholder="+92XXXXXXXXXX"
                />
              </div>
              <p className="text-xs text-gray-500">
                Test sending is not available yet. Messages are not sent until delivery is approved and enabled.
              </p>
            </CardContent>
          )}
        </Card>

        {/* SMS Settings */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <span className="text-2xl">💬</span> SMS Notifications
                </CardTitle>
                <CardDescription>
                  Send payment reminders via SMS
                </CardDescription>
              </div>
              <Switch
                checked={settings?.sms_enabled || false}
                onCheckedChange={(checked) => updateSetting('sms_enabled', checked)}
              />
            </div>
          </CardHeader>
          {settings?.sms_enabled && (
            <CardContent className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  SMS Provider
                </label>
                <Select 
                  value={settings.sms_provider || ''} 
                  onValueChange={(v) => updateSetting('sms_provider', v)}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select SMS provider" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="twilio">Twilio</SelectItem>
                    <SelectItem value="jazzcash">JazzCash SMS</SelectItem>
                    <SelectItem value="zong">Zong SMS</SelectItem>
                    <SelectItem value="telenor">Telenor SMS</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  API Key / Auth Token
                </label>
                <Input
                  type="password"
                  autoComplete="off"
                  value={newKeys.sms}
                  onChange={(e) => setNewKeys({ ...newKeys, sms: e.target.value })}
                  placeholder={credentialStatus?.sms_configured
                    ? 'Key saved — enter a new key to replace it'
                    : 'Enter your SMS API key'}
                />
                {credentialStatus?.sms_configured && (
                  <Button
                    type="button"
                    variant="link"
                    className="h-auto px-0 text-xs text-red-600"
                    onClick={() => handleRemoveKey('sms')}
                  >
                    Remove saved key
                  </Button>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Sender ID
                </label>
                <Input
                  value={settings.sms_sender_id || ''}
                  onChange={(e) => updateSetting('sms_sender_id', e.target.value)}
                  placeholder="INSTALEASE"
                  maxLength={11}
                />
                <p className="text-xs text-gray-500 mt-1">
                  Max 11 characters. This appears as the sender name.
                </p>
              </div>
              <p className="text-xs text-gray-500">
                Test sending is not available yet. Messages are not sent until delivery is approved and enabled.
              </p>
            </CardContent>
          )}
        </Card>

        {/* Email Settings */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <span className="text-2xl">📧</span> Email Notifications
                </CardTitle>
                <CardDescription>
                  Send payment reminders and receipts via email
                </CardDescription>
              </div>
              <Switch
                checked={settings?.email_enabled || false}
                onCheckedChange={(checked) => updateSetting('email_enabled', checked)}
              />
            </div>
          </CardHeader>
          {settings?.email_enabled && (
            <CardContent className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  From Name
                </label>
                <Input
                  value={settings.email_from_name || ''}
                  onChange={(e) => updateSetting('email_from_name', e.target.value)}
                  placeholder="Your Shop Name"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  From Email Address
                </label>
                <Input
                  type="email"
                  value={settings.email_from_address || ''}
                  onChange={(e) => updateSetting('email_from_address', e.target.value)}
                  placeholder="noreply@yourshop.com"
                />
                <p className="text-xs text-gray-500 mt-1">
                  Uses Supabase email by default. Custom SMTP can be configured in Supabase dashboard.
                </p>
              </div>
            </CardContent>
          )}
        </Card>

        {/* Reminder Settings */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span className="text-2xl">⏰</span> Reminder Schedule
            </CardTitle>
            <CardDescription>
              Configure when to send payment reminders
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Days Before Due Date
              </label>
              <Select 
                value={String(settings?.reminder_days_before || 3)} 
                onValueChange={(v) => updateSetting('reminder_days_before', parseInt(v))}
              >
                <SelectTrigger className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">1 day</SelectItem>
                  <SelectItem value="2">2 days</SelectItem>
                  <SelectItem value="3">3 days</SelectItem>
                  <SelectItem value="5">5 days</SelectItem>
                  <SelectItem value="7">7 days</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-gray-500 mt-1">
                Send reminder this many days before the due date
              </p>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Overdue Reminder Schedule
              </label>
              <div className="flex flex-wrap gap-2">
                {[1, 3, 7, 14, 30].map((day) => (
                  <label key={day} className="flex items-center gap-2 px-3 py-2 border rounded-lg cursor-pointer hover:bg-gray-50">
                    <input
                      type="checkbox"
                      checked={settings?.reminder_days_after?.includes(day) || false}
                      onChange={(e) => {
                        const current = settings?.reminder_days_after || [];
                        const updated = e.target.checked
                          ? [...current, day].sort((a, b) => a - b)
                          : current.filter(d => d !== day);
                        updateSetting('reminder_days_after', updated);
                      }}
                      className="h-4 w-4"
                    />
                    <span className="text-sm">{day} day{day > 1 ? 's' : ''}</span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-gray-500 mt-1">
                Send reminders on these days after the due date
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Late Fee Settings */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <span className="text-2xl">💰</span> Automatic Late Fees
                </CardTitle>
                <CardDescription>
                  Automatically apply late fees to overdue installments
                </CardDescription>
              </div>
              <Switch
                checked={settings?.auto_late_fee || false}
                onCheckedChange={(checked) => updateSetting('auto_late_fee', checked)}
              />
            </div>
          </CardHeader>
          {settings?.auto_late_fee && (
            <CardContent>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Late Fee Percentage
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    value={settings.late_fee_percentage || 5}
                    onChange={(e) => updateSetting('late_fee_percentage', parseFloat(e.target.value) || 0)}
                    className="w-24"
                    min={0}
                    max={25}
                    step={0.5}
                  />
                  <span className="text-gray-600">% of installment amount</span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Applied once per installment, after the grace period. A waived fee is never re-applied.
                </p>
              </div>
              <div className="mt-4">
                <label htmlFor="late-fee-grace" className="block text-sm font-medium text-gray-700 mb-1">
                  Grace period (monthly plans)
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="late-fee-grace"
                    type="number"
                    value={settings.late_fee_grace_days ?? 3}
                    onChange={(e) => updateSetting('late_fee_grace_days', Math.min(60, Math.max(0, parseInt(e.target.value) || 0)))}
                    className="w-24"
                    min={0}
                    max={60}
                  />
                  <span className="text-gray-600">days after the due date</span>
                </div>
              </div>
            </CardContent>
          )}
        </Card>

        {/* Harvest plans */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <span className="text-2xl">🌾</span> Harvest Plans (every 6 months)
            </CardTitle>
            <CardDescription>
              Farmers pay after the Rabi and Kharif crops. Remind them early enough to plan the crop sale, and give
              more time before a late fee.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <DayChoices
              label="Reminders before the due date"
              help="Up to 5. The day-before reminder goes by WhatsApp and email; the others by SMS."
              choices={HARVEST_BEFORE_CHOICES}
              value={settings?.harvest_reminder_days_before ?? [30, 7, 1]}
              onChange={(days) => updateSetting('harvest_reminder_days_before', days)}
              unit="before"
            />
            <DayChoices
              label="Follow-ups after the due date"
              help="Up to 5. Guarantors are also told once an installment is overdue."
              choices={HARVEST_AFTER_CHOICES}
              value={settings?.harvest_reminder_days_after ?? [7, 15, 30]}
              onChange={(days) => updateSetting('harvest_reminder_days_after', [...days].sort((a, b) => a - b))}
              unit="late"
            />
            <div>
              <label htmlFor="harvest-grace" className="block text-sm font-medium text-gray-700 mb-1">
                Grace period before the late fee
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="harvest-grace"
                  type="number"
                  value={settings?.harvest_grace_days ?? 15}
                  onChange={(e) => updateSetting('harvest_grace_days', Math.min(90, Math.max(0, parseInt(e.target.value) || 0)))}
                  className="w-24"
                  min={0}
                  max={90}
                />
                <span className="text-gray-600">days after the due date</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Save Button */}
        <div className="flex justify-end">
          <Button onClick={handleSave} disabled={saving} size="lg">
            {saving ? 'Saving...' : '💾 Save All Settings'}
          </Button>
        </div>
      </div>
    </div>
  );
}
