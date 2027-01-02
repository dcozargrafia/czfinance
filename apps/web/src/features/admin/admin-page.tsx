import { useState } from 'react';
import { Navigate } from '@tanstack/react-router';
import { TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { SUPER_ADMIN, authClient } from '#/features/auth/auth-client';
import { formatDate } from '#/shared/dates';
import { m } from '#/shared/i18n';
import { isLoading } from '#/shared/load-state';
import { LoadError } from '#/shared/ui/load-error';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@dqfinance/ui/alert-dialog';
import { Badge } from '@dqfinance/ui/badge';
import { Button } from '@dqfinance/ui/button';
import { DialogPanel } from '@dqfinance/ui/dialog-panel';
import { Empty, EmptyHeader, EmptyTitle } from '@dqfinance/ui/empty';
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@dqfinance/ui/field';
import { Input } from '@dqfinance/ui/input';
import { ListSkeleton } from '@dqfinance/ui/list-skeleton';
import { PageHeader, Section, rowsClass } from '@dqfinance/ui/page';
import { Spinner } from '@dqfinance/ui/spinner';
import { Status } from '@dqfinance/ui/status';
import { Toggle } from '@dqfinance/ui/toggle';
import { ToggleGroup, ToggleGroupItem } from '@dqfinance/ui/toggle-group';
import {
  useAdminSettings,
  useCreateInvite,
  useInvites,
  useRevokeInvite,
  useUpdateAdminSettings,
  useUpdateUser,
  useUsers,
  type Invite,
} from './admin-api';

const MODE_LABEL = {
  open: m.admin_mode_open,
  invite_only: m.admin_mode_invite_only,
  closed: m.admin_mode_closed,
} as const;

const STATUS_LABEL = {
  active: m.admin_invite_status_active,
  used_up: m.admin_invite_status_used_up,
  expired: m.admin_invite_status_expired,
  revoked: m.admin_invite_status_revoked,
} as const;

/** Who may create an account, and whether visitors may try the demo. */
function RegistrationSection() {
  const settings = useAdminSettings();
  const update = useUpdateAdminSettings();

  return (
    <Section label={m.admin_registration()}>
      <LoadError queries={[settings]} />
      {isLoading(settings) ? (
        <ListSkeleton rows={2} />
      ) : settings.data === undefined ? null : (
        <div className="grid gap-8">
          <Field>
            {/* The section heading already names it; the group keeps its own accessible name. */}
            <ToggleGroup
              type="single"
              className="w-fit"
              aria-label={m.admin_registration()}
              value={settings.data.registrationMode}
              disabled={update.isPending}
              onValueChange={(value) => value && update.mutate({ registrationMode: value as keyof typeof MODE_LABEL })}
            >
              {(Object.keys(MODE_LABEL) as (keyof typeof MODE_LABEL)[]).map((mode) => (
                <ToggleGroupItem key={mode} value={mode}>
                  {MODE_LABEL[mode]()}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
            <FieldDescription>{m.admin_registration_hint()}</FieldDescription>
            {settings.data.envInviteCodeConfigured && <FieldDescription>{m.admin_env_invite_note()}</FieldDescription>}
          </Field>
          <Field>
            <FieldLabel>{m.admin_demo()}</FieldLabel>
            <ToggleGroup
              type="single"
              className="w-fit"
              aria-label={m.admin_demo()}
              value={settings.data.demoEnabled ? 'on' : 'off'}
              disabled={update.isPending}
              onValueChange={(value) => value && update.mutate({ demoEnabled: value === 'on' })}
            >
              <ToggleGroupItem value="on">{m.admin_on()}</ToggleGroupItem>
              <ToggleGroupItem value="off">{m.admin_off()}</ToggleGroupItem>
            </ToggleGroup>
            <FieldDescription>{m.admin_demo_hint()}</FieldDescription>
          </Field>
          <FieldError>{update.error?.message}</FieldError>
        </div>
      )}
    </Section>
  );
}

/** The form, then the link it made: the raw token exists only in this response. */
function NewInviteForm({ close, emailConfigured }: { close: () => void; emailConfigured: boolean }) {
  const create = useCreateInvite();
  const [restrict, setRestrict] = useState(false);
  const created = create.data;

  if (created) {
    const { url, emailStatus } = created;
    return (
      <FieldGroup>
        {emailStatus === 'sent' && created.invite.invitedEmail && (
          <p className="text-sm text-ink">{m.admin_invite_email_sent({ email: created.invite.invitedEmail })}</p>
        )}
        {emailStatus === 'failed' && (
          <p role="alert" className="flex gap-2 border border-warning bg-card p-3 text-sm text-warning">
            <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {m.admin_invite_email_failed()}
          </p>
        )}
        <Field>
          <FieldLabel htmlFor="invite-url">{m.admin_invite_link()}</FieldLabel>
          <Input
            id="invite-url"
            value={url}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
            className="font-mono"
          />
          <FieldDescription>{m.admin_invite_once()}</FieldDescription>
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_close()}
          </Button>
          <Button
            type="button"
            onClick={() => void navigator.clipboard.writeText(url).then(() => toast.success(m.admin_invite_copied()))}
          >
            {m.admin_invite_copy()}
          </Button>
        </div>
      </FieldGroup>
    );
  }

  // An empty number field means no limit, so it is left out of the request.
  const optionalNumber = (value: FormDataEntryValue | null) => (value ? Number(value) : undefined);

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const email = String(form.get('email')).trim();
        create.mutate({
          label: String(form.get('label')) || undefined,
          maxUses: optionalNumber(form.get('maxUses')),
          expiresInHours: optionalNumber(form.get('expiresInHours')),
          email: email || undefined,
          restrictToEmail: restrict || undefined,
        });
      }}
    >
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="invite-label">{m.admin_invite_label()}</FieldLabel>
          <Input id="invite-label" name="label" maxLength={80} autoFocus />
        </Field>
        <Field>
          <FieldLabel htmlFor="invite-email">{m.admin_invite_email()}</FieldLabel>
          <Input id="invite-email" name="email" type="email" autoComplete="off" required={restrict} />
          <FieldDescription>
            {emailConfigured ? m.admin_invite_email_hint() : m.admin_invite_email_hint_no_sender()}
          </FieldDescription>
          <Toggle variant="outline" className="w-fit" pressed={restrict} onPressedChange={setRestrict}>
            {m.admin_invite_restrict()}
          </Toggle>
          {restrict && <FieldDescription>{m.admin_invite_restrict_hint()}</FieldDescription>}
        </Field>
        {!restrict && (
          <Field>
            <FieldLabel htmlFor="invite-max-uses">{m.admin_invite_max_uses()}</FieldLabel>
            <Input
              id="invite-max-uses"
              name="maxUses"
              type="number"
              min={1}
              step={1}
              inputMode="numeric"
              className="max-w-32"
            />
            <FieldDescription>{m.admin_invite_optional()}</FieldDescription>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="invite-expires">{m.admin_invite_expires_hours()}</FieldLabel>
          <Input
            id="invite-expires"
            name="expiresInHours"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            className="max-w-32"
          />
          <FieldDescription>{m.admin_invite_optional()}</FieldDescription>
        </Field>
        <FieldError>{create.error?.message}</FieldError>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>
            {m.action_cancel()}
          </Button>
          <Button type="submit" disabled={create.isPending}>
            {create.isPending && <Spinner data-icon="inline-start" />}
            {m.action_create()}
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

function InviteRow({ invite }: { invite: Invite }) {
  const revoke = useRevokeInvite();
  const uses =
    invite.maxUses == null
      ? m.admin_invite_uses_unlimited({ used: invite.usesCount })
      : m.admin_invite_uses({ used: invite.usesCount, max: invite.maxUses });

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-4">
      <div className="grid gap-1">
        <p className="flex flex-wrap items-center gap-2 text-ink">
          {invite.label || m.admin_invite_untitled()}
          <Status kind={invite.status === 'active' ? 'on' : 'off'}>{STATUS_LABEL[invite.status]()}</Status>
        </p>
        <p className="label-mono text-muted-foreground">
          {invite.invitedEmail && `${m.admin_invite_for({ email: invite.invitedEmail })} · `}
          {uses}
          {invite.expiresAt && ` · ${m.admin_invite_expires({ date: formatDate(invite.expiresAt) })}`}
        </p>
      </div>
      {invite.status === 'active' && (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="ghost" size="sm" disabled={revoke.isPending}>
              {m.admin_invite_revoke()}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{m.admin_invite_revoke()}</AlertDialogTitle>
              <AlertDialogDescription>{m.admin_invite_revoke_hint()}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{m.action_cancel()}</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() =>
                  revoke.mutate(invite.id, {
                    onSuccess: () => toast.success(m.admin_invite_revoked()),
                    onError: (error) => toast.error(error.message),
                  })
                }
              >
                {m.admin_invite_revoke()}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </li>
  );
}

function InvitesSection() {
  const invites = useInvites();
  const emailConfigured = Boolean(useAdminSettings().data?.emailConfigured);

  return (
    <Section
      label={m.admin_invites()}
      action={
        // The dialog unmounts its form on close, so the next invite starts empty and the link is gone.
        <DialogPanel trigger={<Button variant="link">{m.admin_invite_new()}</Button>} title={m.admin_invite_new()}>
          {(close) => <NewInviteForm close={close} emailConfigured={emailConfigured} />}
        </DialogPanel>
      }
    >
      <LoadError queries={[invites]} />
      {isLoading(invites) ? (
        <ListSkeleton rows={3} />
      ) : invites.data === undefined ? null : invites.data.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{m.admin_invites_empty()}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className={rowsClass}>
          {invites.data.map((invite) => (
            <InviteRow key={invite.id} invite={invite} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function UsersSection({ selfId }: { selfId: string }) {
  const users = useUsers();
  const update = useUpdateUser();
  const act = (change: Parameters<typeof update.mutate>[0]) =>
    update.mutate(change, { onError: (error) => toast.error(error.message) });

  return (
    <Section label={m.admin_users()}>
      <LoadError queries={[users]} />
      {isLoading(users) ? (
        <ListSkeleton rows={3} />
      ) : users.data === undefined ? null : (
        <ul className={rowsClass}>
          {users.data.map((user) => {
            const isAdmin = user.role === SUPER_ADMIN;
            return (
              <li key={user.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="grid gap-1">
                  <p className="flex flex-wrap items-center gap-2 text-ink">
                    {user.name}
                    {user.id === selfId && <Badge variant="outline">{m.admin_you()}</Badge>}
                    {isAdmin && <Badge variant="outline">{m.admin_role_admin()}</Badge>}
                    {user.banned && <Status kind="off">{m.admin_banned()}</Status>}
                  </p>
                  <p className="label-mono break-all text-muted-foreground">{user.email}</p>
                </div>
                {/* Nobody changes their own role or bans themselves; the server refuses it as well. */}
                {user.id !== selfId && (
                  <div className="flex gap-1" role="group" aria-label={m.admin_user_actions({ name: user.name })}>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={update.isPending}
                      onClick={() => act({ userId: user.id, role: isAdmin ? 'user' : SUPER_ADMIN })}
                    >
                      {isAdmin ? m.admin_remove_admin() : m.admin_make_admin()}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={update.isPending}
                      onClick={() => act({ userId: user.id, banned: !user.banned })}
                    >
                      {user.banned ? m.admin_unban() : m.admin_ban()}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/** The server's own page, for its administrators only: registration, invites and users. */
export function AdminPage() {
  const { data: session } = authClient.useSession();
  // The shell already waited for the session; anyone but an administrator goes home (the API refuses them too).
  if (session?.user.role !== SUPER_ADMIN) return <Navigate to="/overview" />;

  return (
    <>
      <PageHeader title={m.admin_title()} />
      <RegistrationSection />
      <InvitesSection />
      <UsersSection selfId={session.user.id} />
    </>
  );
}
