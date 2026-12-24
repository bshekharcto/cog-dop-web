import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, HostListener, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Building2, KeyRound, LucideAngularModule, Pencil, Plus, Save, Search, Shield, ShieldCheck, Trash2, UserCheck, UserPlus, Users } from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import { AlertPref, AlertPreferencesService, ALL_OFF } from '../../data/alert-preferences.service';
import { TextDialogComponent } from '../devices/text-dialog.component';
import { BadgeComponent, CardComponent, DrawerComponent, EmptyStateComponent, KpiComponent, ToastService } from '../../ui';
import { AccessControlService, AccessLevel, AccessRole, AccessSite, AccessUser, SubModuleAccessRow } from './access-control.service';

type TabId = 'roles' | 'users';

const LEVELS: { id: AccessLevel; label: string; hint: string }[] = [
  { id: 'NONE', label: 'Hidden', hint: 'Module hidden in menu and blocked on API' },
  { id: 'READ', label: 'View', hint: 'Read-only access to screens and reports' },
  { id: 'WRITE', label: 'Edit', hint: 'Create, acknowledge and update records' },
  { id: 'DELETE', label: 'Full', hint: 'Full control including deletes' },
];

const MODULE_DESCRIPTIONS: Record<string, string> = {
  Fleet: 'Overview KPIs, Heat-maps, Hub & Trips, MIS Builder & Standard Reports',
  Map: 'Live Control Room Map, Zone Monitoring & Route Settings',
  Alert: 'Alerts Queue, Incident Register, SLA Scorecard & Vendor Tickets',
  Asset: 'Device Health Diagnostics, Raw Packets & Installation Requests',
  Shift: 'Shift Handover Log entries & 8-hour shift sign-off',
  User: 'Contact Directory & User Account Management',
  Role: 'Users & Roles Matrix, Alert/Delivery Rules, Audit Log & Privacy',
};

@Component({
  selector: 'app-access-control-page',
  standalone: true,
  imports: [DatePipe, FormsModule, LucideAngularModule, BadgeComponent, CardComponent, DrawerComponent, EmptyStateComponent, KpiComponent, TextDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page space-y-5">
      <!-- KPI Ribbon -->
      <section aria-label="Access control summary" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <ui-kpi label="Active users" [value]="activeUserCount()" [hint]="users().length + ' total accounts'" [icon]="icons.userCheck" tone="good" />
        <ui-kpi label="Roles configured" [value]="roles().length" hint="Permission profiles" [icon]="icons.shield" tone="info" />
        <ui-kpi label="Controlled modules" [value]="subModules().length || 7" hint="Per-role visibility & write lock" [icon]="icons.key" tone="neutral" />
        <ui-kpi label="Circles / Sites" [value]="sites().length" hint="Hierarchy scope boundaries" [icon]="icons.building" tone="neutral" />
      </section>

      <!-- Workspace Header & Tab Switcher -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Access control sections" class="inline-flex rounded-lg border border-line bg-surface p-0.5 shadow-card">
          <button type="button" role="tab" [attr.aria-selected]="tab() === 'roles'"
            class="inline-flex h-8 items-center gap-2 rounded-md px-3.5 text-sm transition-colors"
            [class]="tab() === 'roles' ? 'bg-red text-white font-semibold' : 'font-medium text-ink-2 hover:bg-line-soft'"
            (click)="tab.set('roles')">
            <lucide-icon [img]="icons.shield" class="h-4 w-4" aria-hidden="true" />
            Roles &amp; module permissions
          </button>
          <button type="button" role="tab" [attr.aria-selected]="tab() === 'users'"
            class="inline-flex h-8 items-center gap-2 rounded-md px-3.5 text-sm transition-colors"
            [class]="tab() === 'users' ? 'bg-red text-white font-semibold' : 'font-medium text-ink-2 hover:bg-line-soft'"
            (click)="tab.set('users')">
            <lucide-icon [img]="icons.users" class="h-4 w-4" aria-hidden="true" />
            Users &amp; circle scope
          </button>
        </div>

        <div class="flex items-center gap-2">
          @if (tab() === 'roles') {
            <button type="button" class="btn btn-primary !h-9 px-3.5 text-xs" (click)="openNewRole()">
              <lucide-icon [img]="icons.plus" class="h-4 w-4" aria-hidden="true" /> New role
            </button>
          } @else {
            <button type="button" class="btn btn-primary !h-9 px-3.5 text-xs" (click)="openNewUser()">
              <lucide-icon [img]="icons.userPlus" class="h-4 w-4" aria-hidden="true" /> Add user
            </button>
          }
        </div>
      </div>

      <!-- TAB 1: ROLES & MODULE MATRIX -->
      @if (tab() === 'roles') {
        <div class="grid items-stretch gap-4 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <!-- Left: Role Directory (matches right panel height cleanly on desktop) -->
          <div class="relative min-h-[26rem] lg:h-full">
            <ui-card [flush]="true" class="h-full lg:absolute lg:inset-0" title="Roles" subtitle="Pick a role to control what it sees">
              @if (loadingRoles()) {
                <div class="space-y-2 p-4" aria-busy="true">
                  @for (i of [1, 2, 3, 4]; track i) { <div class="h-12 animate-pulse rounded-lg bg-line-soft"></div> }
                </div>
              } @else if (roles().length === 0) {
                <ui-empty [icon]="icons.shield" title="No roles found" text="Create your first role to control module access." />
              } @else {
                <ul class="ui-scroll h-full max-h-[26rem] overflow-y-auto divide-y divide-line-soft lg:max-h-none" aria-label="Roles list">
                  @for (r of roles(); track r.roleId) {
                    <li>
                      <div class="flex items-start gap-2 px-4 py-3 transition-colors"
                        [class]="selectedRoleId() === r.roleId ? 'bg-red-wash/50 border-l-2 border-l-red' : 'hover:bg-canvas/70'">
                        <button type="button" class="min-w-0 flex-1 text-left" (click)="selectRole(r.roleId)">
                          <p class="truncate text-sm font-semibold text-ink">{{ r.roleName }}</p>
                          @if (r.roleDesc) { <p class="mt-0.5 line-clamp-2 text-xs text-ink-2">{{ r.roleDesc }}</p> }
                          <p class="mt-1 text-[11px] text-ink-muted">{{ userCountForRole(r.roleId) }} user{{ userCountForRole(r.roleId) === 1 ? '' : 's' }}</p>
                        </button>
                        <div class="flex shrink-0 items-center gap-1">
                          <button type="button" class="rounded p-1.5 text-ink-muted hover:bg-line-soft hover:text-ink"
                            (click)="openEditRole(r)" [attr.aria-label]="'Edit role ' + r.roleName" title="Edit role">
                            <lucide-icon [img]="icons.edit" class="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button type="button" class="rounded p-1.5 text-ink-muted hover:bg-bad-wash hover:text-bad"
                            (click)="confirm.set({ role: r })" [attr.aria-label]="'Delete role ' + r.roleName" title="Delete role">
                            <lucide-icon [img]="icons.trash" class="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </li>
                  }
                </ul>
              }
            </ui-card>
          </div>

          <!-- Right: Module Permission Matrix -->
          <ui-card [flush]="true"
            [title]="selectedRole() ? selectedRole()!.roleName + ' — module access' : 'Module access'"
            subtitle="Set each module to Hidden, View, Edit or Full. Hidden modules disappear from menus and block API calls.">
            <div actions class="flex items-center gap-2">
              @if (dirtyMatrix()) {
                <button type="button" class="btn btn-secondary !h-8 px-3 text-xs" (click)="resetMatrix()" [disabled]="savingPerms()">Discard</button>
              }
              <button type="button" class="btn btn-primary !h-8 px-3.5 text-xs" (click)="saveMatrix()" [disabled]="!dirtyMatrix() || savingPerms() || !selectedRole()">
                <lucide-icon [img]="icons.save" class="h-3.5 w-3.5" aria-hidden="true" />
                {{ savingPerms() ? 'Saving...' : 'Save permissions' }}
              </button>
            </div>

            @if (loadingPerms()) {
              <div class="space-y-2 p-4" aria-busy="true">
                @for (i of [1, 2, 3, 4, 5]; track i) { <div class="h-12 animate-pulse rounded-lg bg-line-soft"></div> }
              </div>
            } @else if (!selectedRole()) {
              <ui-empty [icon]="icons.shieldCheck" title="Choose a role" text="Select a role on the left to inspect or change its module permissions." />
            } @else if (draftPerms().length === 0) {
              <ui-empty [icon]="icons.key" title="No modules returned" text="No sub-modules were returned for this role from the server." />
            } @else {
              <div class="ui-scroll overflow-x-auto">
                <table class="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr class="border-b border-line bg-canvas text-left text-xs font-semibold uppercase tracking-wide text-ink-muted">
                      <th scope="col" class="px-4 py-2.5">Module</th>
                      <th scope="col" class="px-3 py-2.5">Area</th>
                      <th scope="col" class="sticky-end-canvas px-4 py-2.5 text-right">Access level</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-line-soft">
                    @for (row of draftPerms(); track row.subModuleId) {
                      <tr class="hover:bg-canvas/50">
                        <td class="px-4 py-3">
                          <p class="font-semibold text-ink">{{ row.subModuleName }}</p>
                          <p class="mt-0.5 text-xs text-ink-2">{{ describeModule(row) }}</p>
                        </td>
                        <td class="px-3 py-3 whitespace-nowrap">
                          <ui-badge tone="neutral" [dot]="false">{{ row.category || 'Core' }}</ui-badge>
                        </td>
                        <td class="sticky-end px-4 py-3 text-right">
                          <div role="group" [attr.aria-label]="'Permission for ' + row.subModuleName"
                            class="inline-flex rounded-lg border border-line bg-canvas p-0.5">
                            @for (lvl of levels; track lvl.id) {
                              <button type="button"
                                class="h-7 whitespace-nowrap rounded-md px-2.5 text-xs transition-colors"
                                [class]="row.rolePermission === lvl.id
                                  ? (lvl.id === 'NONE' ? 'bg-ink text-white font-semibold' : 'bg-red text-white font-semibold')
                                  : 'font-medium text-ink-2 hover:bg-surface hover:text-ink'"
                                [attr.aria-pressed]="row.rolePermission === lvl.id"
                                [title]="lvl.hint"
                                (click)="setModuleLevel(row.subModuleId, lvl.id)">
                                {{ lvl.label }}
                              </button>
                            }
                          </div>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <p class="border-t border-line-soft px-4 py-2.5 text-xs text-ink-muted">
                Changes take effect immediately on the API and next page load / sign-in for affected users.
              </p>
            }
          </ui-card>
        </div>
      }

      <!-- TAB 2: USERS & CIRCLE SCOPE -->
      @if (tab() === 'users') {
        <ui-card [flush]="true" title="User directory" [subtitle]="filteredUsers().length + ' matching account' + (filteredUsers().length === 1 ? '' : 's')">
          <div class="flex flex-wrap items-center gap-2.5 border-b border-line-soft p-3.5">
            <label class="relative min-w-[14rem] flex-1">
              <span class="sr-only">Search users</span>
              <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true" />
              <input type="search" class="input !pl-9" placeholder="Search name, username, email or circle" [value]="userQuery()" (input)="userQuery.set($any($event.target).value)" />
            </label>
            <div role="group" aria-label="Filter by role" class="flex flex-wrap gap-1 rounded-lg border border-line bg-canvas p-0.5">
              <button type="button" class="h-8 rounded-md px-2.5 text-xs transition-colors"
                [class]="roleFilter() === 0 ? 'bg-surface font-semibold text-ink shadow-card' : 'font-medium text-ink-2 hover:text-ink'"
                [attr.aria-pressed]="roleFilter() === 0" (click)="roleFilter.set(0)">All roles</button>
              @for (r of roles(); track r.roleId) {
                <button type="button" class="h-8 rounded-md px-2.5 text-xs transition-colors"
                  [class]="roleFilter() === r.roleId ? 'bg-surface font-semibold text-ink shadow-card' : 'font-medium text-ink-2 hover:text-ink'"
                  [attr.aria-pressed]="roleFilter() === r.roleId" (click)="roleFilter.set(r.roleId)">{{ r.roleName }}</button>
              }
            </div>
          </div>

          @if (filteredUsers().length === 0) {
            <ui-empty [icon]="icons.users" title="No users match" text="Try clearing the search or role filter, or add a new account." />
          } @else {
            <div class="ui-scroll max-h-[34rem] overflow-auto">
              <table class="w-full min-w-[980px] text-sm">
                <thead class="sticky top-0 z-10">
                  <tr class="border-b border-line bg-canvas text-left text-xs font-semibold uppercase tracking-wide text-ink-muted">
                    <th scope="col" class="px-4 py-2.5">User</th>
                    <th scope="col" class="px-3 py-2.5">Roles</th>
                    <th scope="col" class="px-3 py-2.5">Circle / Site scope</th>
                    <th scope="col" class="px-3 py-2.5">Last login</th>
                    <th scope="col" class="px-3 py-2.5">Status</th>
                    <th scope="col" class="px-3 py-2.5">Alert notifications</th>
                    <th scope="col" class="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-line-soft">
                  @for (u of filteredUsers(); track u.id) {
                    <tr class="hover:bg-canvas/60">
                      <td class="px-4 py-3">
                        <p class="font-semibold text-ink">{{ fullName(u) }} <span class="font-normal text-ink-muted">&#64;{{ u.userName }}</span></p>
                        <p class="text-xs text-ink-2">{{ u.email || 'No email' }} @if (u.mobile) { · {{ u.mobile }} }</p>
                      </td>
                      <td class="px-3 py-3">
                        <div class="flex flex-wrap gap-1">
                          @for (rName of roleNamesOf(u); track rName) {
                            <ui-badge tone="info" [dot]="false">{{ rName }}</ui-badge>
                          } @empty {
                            <span class="text-xs text-ink-muted">No role</span>
                          }
                        </div>
                      </td>
                      <td class="px-3 py-3">
                        @if (u.mappedSites.length === 0) {
                          <span class="text-xs text-ink-muted">None assigned</span>
                        } @else if (sites().length > 0 && u.mappedSites.length >= sites().length) {
                          <ui-badge tone="good" [dot]="false">All circles ({{ u.mappedSites.length }})</ui-badge>
                        } @else {
                          <span class="text-xs text-ink-2">{{ siteNames(u) }}</span>
                        }
                      </td>
                      <td class="px-3 py-3 whitespace-nowrap text-xs text-ink-2">
                        {{ u.lastLoggedIn ? (u.lastLoggedIn | date: 'dd MMM, HH:mm') : 'Never' }}
                      </td>
                      <td class="px-3 py-3">
                        <ui-badge [tone]="u.isActive ? 'good' : 'neutral'">{{ u.isActive ? 'Active' : 'Disabled' }}</ui-badge>
                      </td>
                      <td class="px-3 py-3">
                        <div class="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-2">
                          @for (c of alertChannels; track c.key) {
                            <label class="flex items-center gap-1" [class.cursor-pointer]="canEditPrefs()">
                              <input type="checkbox" class="h-3.5 w-3.5 accent-red" [checked]="prefOf(u.id)[c.key]" [disabled]="!canEditPrefs()"
                                [attr.aria-label]="c.label + ' alerts for ' + u.userName" (change)="setPref(u, c.key, $any($event.target).checked)" />
                              {{ c.label }}
                            </label>
                          }
                        </div>
                      </td>
                      <td class="px-4 py-3 text-right whitespace-nowrap">
                        <button type="button" class="btn btn-secondary !h-8 px-2.5 text-xs mr-1.5" (click)="openEditUser(u)">Edit access</button>
                        <button type="button" class="btn btn-ghost !h-8 px-2.5 text-xs" (click)="askToggle(u)">
                          {{ u.isActive ? 'Disable' : 'Reactivate' }}
                        </button>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </ui-card>
      }
    </div>

    <!-- ROLE CREATE / EDIT DRAWER -->
    @if (confirmCopy(); as c) {
      <dop-text-dialog [title]="c.title" [hint]="c.hint" [action]="c.action" busyLabel="Working" [withText]="false" [busy]="confirmBusy()"
        (submit)="runConfirm()" (cancel)="closeConfirm()" />
    }

    @if (leaving()) {
      <dop-text-dialog title="Leave without saving?" [withText]="false" action="Leave and discard" cancelLabel="Stay on this page"
        [hint]="'You changed the permissions of ' + (selectedRole()?.roleName ?? 'this role') + ' and have not saved them. If you leave now, those changes are lost.'"
        (submit)="answerLeave(true)" (cancel)="answerLeave(false)" />
    }

    @if (askCreate()) {
      <dop-text-dialog title="Discard unsaved changes?" [withText]="false" action="Discard and create role" cancelLabel="Keep editing"
        [hint]="'You changed the permissions of ' + (selectedRole()?.roleName ?? 'this role') + ' and have not saved them. Creating the role selects it and discards those changes.'"
        (submit)="confirmCreate()" (cancel)="askCreate.set(false)" />
    }

    @if (pendingRole(); as next) {
      <dop-text-dialog title="Discard unsaved changes?" [withText]="false" action="Discard and switch" cancelLabel="Stay on this role"
        [hint]="'You changed the permissions of ' + (selectedRole()?.roleName ?? 'this role') + ' and have not saved them. Switching to ' + next.roleName + ' will discard those changes.'"
        (submit)="confirmSwitch()" (cancel)="pendingRoleId.set(null)" />
    }

    <ui-drawer [(open)]="roleDrawerOpen" [title]="editingRoleId() ? 'Edit role' : 'New role'" width="440px">
      <form class="space-y-4" (ngSubmit)="submitRole()">
        <div>
          <label class="label" for="role-name">Role name</label>
          <input id="role-name" class="input w-full" maxlength="60" placeholder="e.g. Circle Officer" [ngModel]="roleFormName()" (ngModelChange)="roleFormName.set($event)" name="roleName" required />
        </div>
        <div>
          <label class="label" for="role-desc">Description</label>
          <textarea id="role-desc" class="input min-h-[5rem] w-full" rows="3" maxlength="200" placeholder="What this role can view or manage" [ngModel]="roleFormDesc()" (ngModelChange)="roleFormDesc.set($event)" name="roleDesc"></textarea>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn btn-secondary" (click)="roleDrawerOpen.set(false)">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="!roleFormName().trim() || savingRole()">
            {{ savingRole() ? 'Saving...' : (editingRoleId() ? 'Save role' : 'Create role') }}
          </button>
        </div>
      </form>
    </ui-drawer>

    <!-- USER CREATE / MAPPING DRAWER -->
    <ui-drawer [(open)]="userDrawerOpen" [title]="editingUser() ? 'Edit access — ' + editingUser()!.userName : 'Add new user'" width="500px">
      <form class="space-y-4" (ngSubmit)="submitUser()">
        @if (!editingUser()) {
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label class="label" for="u-first">First name</label>
              <input id="u-first" class="input w-full" [ngModel]="uFirst()" (ngModelChange)="uFirst.set($event)" name="first" required />
            </div>
            <div>
              <label class="label" for="u-last">Last name</label>
              <input id="u-last" class="input w-full" [ngModel]="uLast()" (ngModelChange)="uLast.set($event)" name="last" required />
            </div>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label class="label" for="u-uname">Username</label>
              <input id="u-uname" class="input w-full" [ngModel]="uName()" (ngModelChange)="uName.set($event)" name="uname" required />
            </div>
            <div>
              <label class="label" for="u-pass">Password</label>
              <input id="u-pass" type="password" class="input w-full" [ngModel]="uPass()" (ngModelChange)="uPass.set($event)" name="pass" required />
            </div>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <label class="label" for="u-email">Email</label>
              <input id="u-email" type="email" class="input w-full" [ngModel]="uEmail()" (ngModelChange)="uEmail.set($event)" name="email" required />
            </div>
            <div>
              <label class="label" for="u-mobile">Mobile</label>
              <input id="u-mobile" class="input w-full" [ngModel]="uMobile()" (ngModelChange)="uMobile.set($event)" name="mobile" />
            </div>
          </div>
        }

        <div>
          <span class="label">Assigned roles</span>
          <div class="grid grid-cols-1 gap-1.5 rounded-lg border border-line bg-canvas/50 p-3 sm:grid-cols-2">
            @for (r of roles(); track r.roleId) {
              <label class="flex cursor-pointer items-center gap-2 rounded px-2 py-1 text-sm hover:bg-surface">
                <input type="checkbox" class="h-4 w-4 accent-[#A91D22]" [checked]="uRoleIds().has(r.roleId)" (change)="toggleId(uRoleIds, r.roleId)" />
                <span class="truncate text-ink">{{ r.roleName }}</span>
              </label>
            }
          </div>
        </div>

        <div>
          <span class="label">Circle / Division scope</span>
          <div class="ui-scroll max-h-48 space-y-1 overflow-y-auto rounded-lg border border-line bg-canvas/50 p-3">
            @for (s of sites(); track s.id) {
              <label class="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1 text-sm hover:bg-surface">
                <span class="flex items-center gap-2 min-w-0">
                  <input type="checkbox" class="h-4 w-4 accent-[#A91D22]" [checked]="uSiteIds().has(s.id)" (change)="toggleId(uSiteIds, s.id)" />
                  <span class="truncate text-ink">{{ s.name }}</span>
                </span>
                <span class="text-xs text-ink-muted shrink-0">{{ s.type }}</span>
              </label>
            } @empty {
              <p class="text-xs text-ink-muted">No sites configured yet.</p>
            }
          </div>
        </div>

        @if (userProblem()) { <p class="text-xs font-medium text-bad" role="alert">{{ userProblem() }}</p> }
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" class="btn btn-secondary" (click)="userDrawerOpen.set(false)">Cancel</button>
          <button type="submit" class="btn btn-primary" [disabled]="savingUser() || !!userProblem() || uRoleIds().size === 0 || (!editingUser() && (!uName().trim() || !uEmail().trim() || !uPass().trim()))">
            {{ savingUser() ? 'Saving...' : (editingUser() ? 'Save access' : 'Create user') }}
          </button>
        </div>
      </form>
    </ui-drawer>
  `,
})
export class AccessControlPage {
  private readonly svc = inject(AccessControlService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly alertPrefs = inject(AlertPreferencesService);

  /** Email / SMS / WhatsApp / Pop-ups switches per user id; a user not in the map has all OFF. Read-only without User WRITE. */
  protected readonly prefs = signal<Record<number, AlertPref>>({});
  protected readonly canEditPrefs = computed(() => this.auth.isDemoSession() || this.auth.hasPermission('User', 'WRITE'));
  protected readonly alertChannels = [
    { key: 'emailEnabled', label: 'Email' }, { key: 'smsEnabled', label: 'SMS' }, { key: 'whatsappEnabled', label: 'WhatsApp' }, { key: 'popupEnabled', label: 'Pop-ups' },
  ] as const;

  protected readonly icons = {
    users: Users, userCheck: UserCheck, userPlus: UserPlus, shield: Shield, shieldCheck: ShieldCheck,
    key: KeyRound, building: Building2, plus: Plus, edit: Pencil, trash: Trash2, save: Save, search: Search,
  };
  protected readonly levels = LEVELS;
  protected readonly tab = signal<TabId>('roles');

  protected readonly roles = signal<AccessRole[]>([]);
  protected readonly users = signal<AccessUser[]>([]);
  protected readonly sites = signal<AccessSite[]>([]);
  protected readonly loadingRoles = signal(true);

  protected readonly selectedRoleId = signal<number | null>(null);
  protected readonly selectedRole = computed(() => this.roles().find(r => r.roleId === this.selectedRoleId()) ?? null);

  protected readonly subModules = signal<SubModuleAccessRow[]>([]);
  protected readonly draftPerms = signal<SubModuleAccessRow[]>([]);
  protected readonly loadingPerms = signal(false);
  protected readonly savingPerms = signal(false);
  protected readonly dirtyMatrix = computed(() => {
    const orig = this.subModules();
    const draft = this.draftPerms();
    return orig.length === draft.length && orig.some((r, i) => r.rolePermission !== draft[i]?.rolePermission);
  });

  protected readonly userQuery = signal('');
  protected readonly roleFilter = signal<number>(0);
  protected readonly activeUserCount = computed(() => this.users().filter(u => u.isActive).length);
  protected readonly filteredUsers = computed(() => {
    const q = this.userQuery().trim().toLowerCase();
    const rf = this.roleFilter();
    return this.users().filter(u => {
      if (rf && !u.mappedRoles.includes(rf)) return false;
      if (!q) return true;
      const hay = `${u.userName} ${u.firstName} ${u.lastName} ${u.email} ${u.mappedSites.map(s => s.name).join(' ')}`.toLowerCase();
      return hay.includes(q);
    });
  });

  // Role drawer state
  protected readonly roleDrawerOpen = signal(false);
  protected readonly editingRoleId = signal<number | null>(null);
  protected readonly roleFormName = signal('');
  protected readonly roleFormDesc = signal('');
  protected readonly savingRole = signal(false);

  // User drawer state
  protected readonly userDrawerOpen = signal(false);
  protected readonly editingUser = signal<AccessUser | null>(null);
  protected readonly uFirst = signal('');
  protected readonly uLast = signal('');
  protected readonly uName = signal('');
  protected readonly uEmail = signal('');
  protected readonly uMobile = signal('');
  protected readonly uPass = signal('');
  /** Why a new user cannot be created yet (empty when the entered details are acceptable). */
  protected readonly userProblem = computed(() => {
    if (this.editingUser()) return '';
    if (this.uEmail().trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(this.uEmail().trim())) return 'Enter a valid e-mail address.';
    if (this.uMobile().trim() && !/^\+?[0-9 ]{10,15}$/.test(this.uMobile().trim())) return 'Enter a valid mobile number (10 to 15 digits).';
    if (this.uPass() && this.uPass().length < 8) return 'The password needs at least 8 characters.';
    return '';
  });
  protected readonly uRoleIds = signal<ReadonlySet<number>>(new Set());
  protected readonly uSiteIds = signal<ReadonlySet<number>>(new Set());
  protected readonly savingUser = signal(false);

  constructor() {
    void this.loadAll();
    effect(() => {
      const rid = this.selectedRoleId();
      if (rid !== null) void this.loadRolePerms(rid);
    }, { allowSignalWrites: true });
  }

  protected prefOf(userId: number): AlertPref {
    return this.prefs()[userId] ?? ALL_OFF;
  }

  /** Saves at once; a failed save puts the switch back. */
  protected setPref(u: AccessUser, key: keyof AlertPref, on: boolean): void {
    if (!this.canEditPrefs()) return;
    const before = this.prefOf(u.id);
    const next = { ...before, [key]: on };
    this.prefs.update(m => ({ ...m, [u.id]: next }));
    this.alertPrefs.saveUser(u.id, next).subscribe({
      next: () => this.toast.success(`Alert notifications saved for ${u.userName}.`),
      error: () => {
        this.prefs.update(m => ({ ...m, [u.id]: before }));
        this.toast.error(`Could not save alert notifications for ${u.userName}.`);
      },
    });
  }

  private async loadAll(): Promise<void> {
    this.loadingRoles.set(true);
    try {
      const [roles, users, sites] = await Promise.all([
        firstValueFrom(this.svc.getRoles()),
        firstValueFrom(this.svc.getUsers()),
        firstValueFrom(this.svc.getSites()),
      ]);
      this.roles.set(roles);
      this.users.set(users);
      this.sites.set(sites);
      // not awaited: a failed lookup only leaves every switch OFF, it must not block the page
      this.alertPrefs.getUsers().subscribe({
        next: list => this.prefs.set(Object.fromEntries(list.map(p => [p.userId, p]))),
        error: () => undefined,
      });
      if (roles.length > 0 && !this.selectedRoleId()) {
        this.selectedRoleId.set(roles[0].roleId);
      }
    } catch (e: unknown) {
      this.toast.error((e as { message?: string })?.message || 'Could not load roles and users.');
    } finally {
      this.loadingRoles.set(false);
    }
  }

  private async loadRolePerms(roleId: number): Promise<void> {
    this.loadingPerms.set(true);
    try {
      const rows = await firstValueFrom(this.svc.getRoleSubModules(roleId));
      this.subModules.set(rows);
      this.draftPerms.set(rows.map(r => ({ ...r })));
    } catch {
      this.toast.error('Could not load module permissions for this role.');
    } finally {
      this.loadingPerms.set(false);
    }
  }

  /** The role the user clicked while the current one has unsaved edits; set until they choose. */
  protected readonly pendingRoleId = signal<number | null>(null);
  protected readonly pendingRole = computed(() => this.roles().find(r => r.roleId === this.pendingRoleId()) ?? null);

  /** The user to disable or the role to delete, until the person confirms or cancels. */
  protected readonly confirm = signal<{ user: AccessUser } | { role: AccessRole } | null>(null);
  protected readonly confirmBusy = signal(false);
  protected readonly confirmCopy = computed(() => {
    const c = this.confirm();
    if (!c) return null;
    if ('user' in c) {
      const u = c.user;
      const name = `${u.firstName} ${u.lastName}`.trim() || u.userName;
      const who = `${name} (${u.userName})`;
      // On the live server a user with no role and no circle is deleted for good instead of deactivated.
      const erased = !this.auth.isDemoSession() && u.mappedRoles.length === 0 && u.mappedSites.length === 0;
      const self = u.userName === this.auth.user()?.userName ? ' This is your own account: you will not be able to sign in again.' : '';
      return {
        title: `Disable ${u.userName}?`,
        action: erased ? 'Delete user' : 'Disable user',
        hint: erased
          ? `${who} has no role or circle, so the server will delete this account permanently.${self}`
          : `${who} will no longer be able to sign in. Their role and circle assignments are kept.${self}`,
      };
    }
    const r = c.role;
    const n = this.userCountForRole(r.roleId);
    const edits = this.selectedRoleId() === r.roleId && this.dirtyMatrix() ? ' Your unsaved permission changes for this role will be lost too.' : '';
    return {
      title: `Delete the role ${r.roleName}?`,
      action: 'Delete role',
      hint: n > 0
        ? `${n} user${n === 1 ? ' is' : 's are'} assigned to this role, and it cannot be deleted while they are.`
        : `This removes the role and its module permissions for good. It cannot be undone.${edits}`,
    };
  });

  protected askToggle(u: AccessUser): void {
    if (u.isActive) this.confirm.set({ user: u });
    else void this.toggleUser(u); // reactivating is not destructive
  }

  protected closeConfirm(): void {
    if (!this.confirmBusy()) this.confirm.set(null);
  }

  protected async runConfirm(): Promise<void> {
    const c = this.confirm();
    if (!c || this.confirmBusy()) return;
    this.confirmBusy.set(true);
    try {
      if ('user' in c) await this.toggleUser(c.user);
      else await this.removeRole(c.role);
    } finally {
      this.confirmBusy.set(false);
      this.confirm.set(null);
    }
  }

  /** Creating a role selects it, which drops the open role's unsaved edits (BUG-27). */
  protected readonly askCreate = signal(false);

  protected confirmCreate(): void {
    this.askCreate.set(false);
    void this.submitRole(true);
  }

  /** Router guard (BUG-26): true to leave now, else a promise answered by the leave dialog. */
  protected readonly leaving = signal(false);
  private answerLeaveFn: ((ok: boolean) => void) | null = null;

  canLeave(): boolean | Promise<boolean> {
    if (!this.dirtyMatrix()) return true;
    this.answerLeaveFn?.(false); // a second navigation replaces the first question
    this.leaving.set(true);
    return new Promise<boolean>(resolve => (this.answerLeaveFn = resolve));
  }

  protected answerLeave(ok: boolean): void {
    const answer = this.answerLeaveFn;
    this.answerLeaveFn = null;
    this.leaving.set(false);
    answer?.(ok);
  }

  /** Browser refresh, tab close or leaving the site; the browser shows its own text. */
  @HostListener('window:beforeunload', ['$event'])
  protected warnOnUnload(e: BeforeUnloadEvent): void {
    if (this.dirtyMatrix()) e.preventDefault();
  }

  protected selectRole(roleId: number): void {
    if (roleId === this.selectedRoleId()) return;
    if (this.dirtyMatrix()) this.pendingRoleId.set(roleId); // never drop edits silently
    else this.selectedRoleId.set(roleId);
  }

  protected confirmSwitch(): void {
    const id = this.pendingRoleId();
    this.pendingRoleId.set(null);
    if (id !== null) this.selectedRoleId.set(id); // the effect reloads that role's saved permissions
  }

  protected setModuleLevel(subModuleId: number, level: AccessLevel): void {
    this.draftPerms.update(rows => rows.map(r => r.subModuleId === subModuleId ? { ...r, rolePermission: level } : r));
  }

  protected resetMatrix(): void {
    this.draftPerms.set(this.subModules().map(r => ({ ...r })));
  }

  protected async saveMatrix(): Promise<void> {
    const rid = this.selectedRoleId();
    if (rid == null || this.savingPerms()) return;
    this.savingPerms.set(true);
    try {
      await firstValueFrom(this.svc.saveRoleSubModules(rid, this.draftPerms()));
      await this.loadRolePerms(rid);
      this.auth.loadModulePermissions(true);
      this.toast.success('Module permissions saved.');
    } catch {
      this.toast.error('Could not save permissions.');
    } finally {
      this.savingPerms.set(false);
    }
  }

  protected openNewRole(): void {
    this.editingRoleId.set(null);
    this.roleFormName.set('');
    this.roleFormDesc.set('');
    this.roleDrawerOpen.set(true);
  }

  protected openEditRole(r: AccessRole): void {
    this.editingRoleId.set(r.roleId);
    this.roleFormName.set(r.roleName);
    this.roleFormDesc.set(r.roleDesc || '');
    this.roleDrawerOpen.set(true);
  }

  protected async submitRole(discardOk = false): Promise<void> {
    if (!this.roleFormName().trim() || this.savingRole()) return;
    if (!this.editingRoleId() && !discardOk && this.dirtyMatrix()) {
      this.askCreate.set(true);
      return;
    }
    this.savingRole.set(true);
    try {
      const eid = this.editingRoleId();
      if (eid) {
        const updated = await firstValueFrom(this.svc.updateRole(eid, this.roleFormName(), this.roleFormDesc()));
        this.roles.update(list => list.map(r => r.roleId === eid ? updated : r));
        this.toast.success('Role updated.');
      } else {
        const created = await firstValueFrom(this.svc.createRole(this.roleFormName(), this.roleFormDesc()));
        this.roles.update(list => [...list, created]);
        this.selectedRoleId.set(created.roleId);
        this.toast.success('Role created.');
      }
      this.roleDrawerOpen.set(false);
    } catch (e: unknown) {
      this.toast.error((e as { error?: { message?: string }; message?: string })?.error?.message || 'Could not save role.');
    } finally {
      this.savingRole.set(false);
    }
  }

  protected async removeRole(r: AccessRole): Promise<void> {
    try {
      await firstValueFrom(this.svc.deleteRole(r.roleId));
      const next = this.roles().filter(x => x.roleId !== r.roleId);
      this.roles.set(next);
      if (this.selectedRoleId() === r.roleId) this.selectedRoleId.set(next[0]?.roleId ?? null);
      this.toast.success(`Deleted ${r.roleName}.`);
    } catch (e: unknown) {
      this.toast.error((e as { error?: { message?: string }; message?: string })?.error?.message || (e as { message?: string })?.message || 'Cannot delete a role while users are assigned to it.');
    }
  }

  protected openNewUser(): void {
    this.editingUser.set(null);
    this.uFirst.set('');
    this.uLast.set('');
    this.uName.set('');
    this.uEmail.set('');
    this.uMobile.set('');
    this.uPass.set('');
    this.uRoleIds.set(new Set()); // no default role: the first one in the list can be ROOT; "Create user" stays disabled until a role is chosen
    this.uSiteIds.set(new Set());
    this.userDrawerOpen.set(true);
  }

  protected openEditUser(u: AccessUser): void {
    this.editingUser.set(u);
    this.uRoleIds.set(new Set(u.mappedRoles));
    this.uSiteIds.set(new Set(u.mappedSites.map(s => s.id)));
    this.userDrawerOpen.set(true);
  }

  protected async submitUser(): Promise<void> {
    if (this.savingUser()) return;
    this.savingUser.set(true);
    try {
      const eu = this.editingUser();
      const roleIds = [...this.uRoleIds()];
      const siteIds = [...this.uSiteIds()];
      if (eu) {
        await firstValueFrom(this.svc.updateUserMappings(eu.id, roleIds, siteIds));
        this.toast.success(`Updated access for ${eu.userName}.`);
      } else {
        await firstValueFrom(this.svc.createUser({
          userName: this.uName(), firstName: this.uFirst(), lastName: this.uLast(),
          email: this.uEmail(), mobile: this.uMobile(), password: this.uPass(),
          mappedRoles: roleIds, mappedSites: siteIds,
        }));
        this.toast.success(`Created user ${this.uName().trim()}.`);
      }
      this.users.set(await firstValueFrom(this.svc.getUsers()));
      this.userDrawerOpen.set(false);
    } catch (e: unknown) {
      const err = e as { error?: { message?: string }; message?: string };
      this.toast.error(err?.error?.message || (e instanceof Error ? err.message : '') || 'Could not save user.');
      // the user may exist even though saving its access failed: show it in the list
      void firstValueFrom(this.svc.getUsers()).then(list => this.users.set(list)).catch(() => undefined);
    } finally {
      this.savingUser.set(false);
    }
  }

  protected async toggleUser(u: AccessUser): Promise<void> {
    try {
      await firstValueFrom(this.svc.toggleUserActive(u.id, u.isActive));
      this.users.set(await firstValueFrom(this.svc.getUsers()));
      this.toast.success(u.isActive ? `Disabled ${u.userName}.` : `Updated ${u.userName}.`);
    } catch {
      this.toast.error('Could not update user status.');
    }
  }

  protected toggleId(sig: { update(fn: (s: ReadonlySet<number>) => ReadonlySet<number>): void }, id: number): void {
    sig.update(cur => {
      const next = new Set(cur);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  protected userCountForRole(roleId: number): number {
    return this.users().filter(u => u.mappedRoles.includes(roleId)).length;
  }

  protected roleNamesOf(u: AccessUser): string[] {
    const names = u.mappedRoles
      .map(id => this.roles().find(r => r.roleId === id)?.roleName)
      .filter((n): n is string => Boolean(n));
    return names.length > 0 ? names : (u.primaryRoleName ? [u.primaryRoleName] : []);
  }

  protected fullName(u: AccessUser): string {
    const n = `${u.firstName} ${u.lastName}`.trim();
    return n || u.userName;
  }

  protected siteNames(u: AccessUser): string {
    return u.mappedSites.map(s => s.name).join(', ');
  }

  protected describeModule(row: SubModuleAccessRow): string {
    return row.description || MODULE_DESCRIPTIONS[row.subModuleName] || 'Platform module permission';
  }
}
