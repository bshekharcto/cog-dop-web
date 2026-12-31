import { NgTemplateOutlet } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, HostListener, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { ChevronDown, ChevronRight, Clock, ListTree, LucideAngularModule, MapPin, Monitor, RefreshCw, Search, Smartphone, Tablet, UserCheck, Users } from 'lucide-angular';
import { catchError, combineLatest, of, switchMap, tap, timer } from 'rxjs';
import { ActivityApi } from '../../data/activity.api';
import { ActivityQuery, ActivitySession, ActivitySummary } from '../../data/activity.models';
import { CardComponent, DateRange, DateRangeComponent, EmptyStateComponent, KpiComponent, Opt, SelectComponent, TabsComponent } from '../../ui';
import { TabItem } from '../../ui/tabs.component';
import {
  PERIODS, Period, RoleGroup, dayText, deviceKind, deviceText, duration, istStamp, istToday, latLngText, mapsUrl, matchesSearch, placeText,
  mergedShares, pageShares, periodRange, roleGroups, roleText, sessionsOfIp, sessionsOfUser, share, usersOfIp, usersOfModule,
} from './activity-model';

/** The report is redrawn from the server this often. */
const REFRESH_MS = 60_000;
const KNOWN_APPS = ['DOP_WEB', 'MOBILE', 'WEB'];
/**
 * User activity (Root / Admin): who signed in, from where, on what device and how long they spent in each module.
 * Everything is worked out by cog-core-api (/api/activity/sessions and /summary): this screen only shows it, asks for
 * the next 50 sign-ins when "Show more" is pressed and refreshes every minute. Times are India time.
 */
@Component({
  selector: 'dop-user-activity-page',
  standalone: true,
  imports: [NgTemplateOutlet, LucideAngularModule, CardComponent, DateRangeComponent, EmptyStateComponent, KpiComponent, SelectComponent, TabsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [`
    .ua-table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    .ua-table th { position: sticky; top: 0; background: rgb(var(--canvas-rgb)); text-align: left; padding: 9px 12px; font-size: 0.75rem; font-weight: 600; letter-spacing: 0.04em; text-transform: uppercase; white-space: nowrap; color: rgb(var(--ink-muted-rgb)); border-bottom: 1px solid rgb(var(--line-rgb)); }
    .ua-table td { padding: 10px 10px; vertical-align: middle; border-bottom: 1px solid rgb(var(--line-rgb)); }
    .ua-row { cursor: pointer; }
    .ua-row:hover td { background: rgb(var(--ip-red-wash-rgb) / 0.5); }
    .ua-row--open td { background: rgb(var(--canvas-rgb)); }
    .ua-detail td { background: rgb(var(--canvas-rgb)); }
  `],
  template: `
    <div class="page space-y-4">
      <!-- What to look at -->
      <div class="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-3 shadow-card">
        <div class="flex flex-wrap items-center gap-3">
          <div role="group" aria-label="Period" class="flex flex-wrap gap-1 rounded-lg bg-canvas p-1">
            @for (p of periods; track p.id) {
              <button type="button" class="rounded-md px-3 py-1.5 text-sm font-medium transition-colors"
                [class]="period() === p.id ? 'bg-red text-white shadow-card' : 'text-ink-muted hover:text-ink'"
                [attr.aria-pressed]="period() === p.id" (click)="setPeriod(p.id)">{{ p.label }}</button>
            }
          </div>
          <div class="w-full sm:w-48">
            <ui-date-range label="Custom range" placeholder="Pick days" [from]="period() === 'custom' ? range().from : ''" [to]="period() === 'custom' ? range().to : ''" (rangeChange)="setCustom($event)" />
          </div>
        </div>
        <div class="flex flex-wrap items-end gap-2">
          <!-- Roles and users -->
          <div class="relative" #treeBox>
            <button type="button" class="btn btn-secondary" [class.!border-red]="hiddenCount() > 0" (click)="treeOpen.set(!treeOpen())" [attr.aria-expanded]="treeOpen()" title="Choose which roles and users to show">
              <lucide-icon [img]="icons.tree" class="h-4 w-4" aria-hidden="true"></lucide-icon>
              Roles &amp; users
              <span class="text-ink-muted">{{ hiddenCount() === 0 ? 'all ' + userCount() : (userCount() - hiddenCount()) + ' of ' + userCount() }}</span>
            </button>
            @if (treeOpen()) {
              <div class="absolute right-0 top-full z-30 mt-1.5 max-h-96 w-80 overflow-auto rounded-xl border border-line bg-surface p-2 shadow-pop" role="dialog" aria-label="Roles and users">
                <div class="mb-1 flex justify-between border-b border-line px-1 pb-1.5 text-xs font-semibold">
                  <button type="button" class="text-red hover:underline" (click)="off.set(emptySet)">Select all</button>
                  <button type="button" class="text-red hover:underline" (click)="clearAll()">Clear</button>
                </div>
                @if (groups().length === 0) { <p class="px-1 py-2 text-sm text-ink-muted">No sign-ins in this period.</p> }
                @for (g of groups(); track g.role) {
                  <div>
                    <div class="flex items-center gap-1 rounded-md px-1 py-1 text-sm hover:bg-canvas">
                      <button type="button" class="flex h-6 w-6 items-center justify-center rounded text-ink-muted hover:text-red" (click)="fold(g.role)" [attr.aria-label]="(folded().has(g.role) ? 'Open ' : 'Close ') + g.role">
                        <lucide-icon [img]="folded().has(g.role) ? icons.right : icons.down" class="h-3.5 w-3.5" aria-hidden="true"></lucide-icon>
                      </button>
                      <label class="flex flex-1 cursor-pointer items-center gap-2 font-semibold">
                        <input type="checkbox" [checked]="roleOn(g) === g.users.length" [indeterminate]="roleOn(g) > 0 && roleOn(g) < g.users.length" (change)="toggleRole(g)" [attr.aria-label]="'All ' + g.role + ' users'" />
                        {{ g.role }}
                      </label>
                      <span class="text-xs text-ink-muted">{{ roleOn(g) }}/{{ g.users.length }} · {{ g.signIns }} sign-in{{ g.signIns === 1 ? '' : 's' }}</span>
                    </div>
                    @if (!folded().has(g.role)) {
                      @for (u of g.users; track u.id) {
                        <label class="ml-7 flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-canvas">
                          <input type="checkbox" [checked]="!off().has(u.id)" (change)="toggleUser(u.id)" [attr.aria-label]="u.name + ' (' + g.role + ')'" />
                          <span class="min-w-0 flex-1 truncate">{{ u.name }}</span>
                          <span class="text-xs text-ink-muted">{{ u.signIns }}</span>
                        </label>
                      }
                    }
                  </div>
                }
              </div>
            }
          </div>
          @if (clientOptions().length > 0) {
            <div class="w-full sm:w-48">
              <ui-select label="Client" placeholder="All clients" [options]="clientOptions()" [value]="clientId()" (valueChange)="clientId.set($event)" [clearable]="true" />
            </div>
          }
          <div class="w-full sm:w-36">
            <ui-select label="App" placeholder="All apps" [options]="appOptions()" [value]="app()" (valueChange)="app.set($event)" [clearable]="true" />
          </div>
          <div class="w-full sm:w-52">
            <label class="label" for="ua-search">Search</label>
            <div class="relative">
              <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden="true"></lucide-icon>
              <input id="ua-search" type="search" class="input w-full !pl-9" placeholder="Name, role, device, IP or module" [value]="search()" (input)="search.set($any($event.target).value)" />
            </div>
          </div>
          <button type="button" class="btn btn-secondary" (click)="refresh()" [disabled]="loading()" aria-label="Refresh" title="Refresh (it also refreshes every minute)">
            <lucide-icon [img]="icons.refresh" class="h-4 w-4" [class.animate-spin]="loading()" aria-hidden="true"></lucide-icon>
          </button>
        </div>
      </div>

      @if (forbidden()) {
        <ui-card><ui-empty title="You do not have access to User activity" text="Ask an administrator to give your role the 'User Activity' permission." [icon]="icons.users" /></ui-card>
      } @else if (error()) {
        <ui-card><ui-empty title="User activity could not be loaded" text="Check your connection and press Refresh." [icon]="icons.users" /></ui-card>
      } @else {
        <!-- Headline numbers -->
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <ui-kpi label="Active now" [value]="kpi().activeNow" hint="reported in the last few minutes" [icon]="icons.live" tone="good" />
          <ui-kpi label="Sign-ins" [value]="kpi().signIns" [hint]="rangeText()" [icon]="icons.check" tone="info" />
          <ui-kpi label="Users" [value]="kpi().users" hint="who signed in" [icon]="icons.users" tone="brand" />
          <ui-kpi label="Total time in modules" [value]="kpi().total" hint="all users together" [icon]="icons.clock" />
          <ui-kpi label="Average time in modules" [value]="kpi().average" hint="per sign-in" [icon]="icons.clock" />
        </div>

        <ui-card [flush]="true">
          <div class="flex flex-wrap items-center justify-between gap-2 px-3 pt-1">
            <ui-tabs [items]="tabs()" [(active)]="tab" />
            <span class="pb-1 text-xs text-ink-muted">{{ rangeLabel() }} · times are IST</span>
          </div>
          @if (!summary() && loading()) {
            <p class="p-6 text-sm text-ink-muted" role="status">Loading user activity…</p>
          } @else if (tab() === 'signins') {
            @if (shownSessions().length === 0) {
              <ui-empty title="No sign-ins found" text="Try a longer period, or clear the search and filters." [icon]="icons.users" />
            } @else {
              <div class="overflow-auto">
                <table class="ua-table">
                  <thead>
                    <tr>
                      <th></th><th>User</th>@if (showClient()) { <th>Client</th> }<th>Role</th><th>Signed in</th><th>Signed out</th><th>Signed in for</th><th>In modules</th><th>Device</th><th>IP address</th><th>Most used module</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (s of shownSessions(); track s.id) {
                      <tr class="ua-row" [class.ua-row--open]="openId() === s.id" (click)="toggle(s.id)">
                        <td class="w-7 text-ink-muted"><lucide-icon [img]="openId() === s.id ? icons.down : icons.right" class="h-3.5 w-3.5" aria-hidden="true"></lucide-icon></td>
                        <td class="min-w-[11rem] max-w-[16rem]">
                          <span class="font-semibold text-ink">{{ s.fullName }}</span>
                          @if (s.resumed) { <span class="ml-2 rounded-full border border-line bg-canvas px-2 py-px text-[11px] font-semibold text-ink-muted" title="Came back after being away for a while">returned</span> }
                          <div class="text-xs text-ink-muted">{{ s.userName }} · {{ s.app || '–' }}</div>
                        </td>
                        @if (showClient()) { <td class="whitespace-nowrap">{{ s.clientName || '–' }}</td> }
                        <td><span class="inline-block rounded-full border border-line bg-canvas px-2 py-px text-xs font-semibold">{{ role(s.role) }}</span></td>
                        <td class="whitespace-nowrap">{{ stamp(s.loginAt) }}</td>
                        <td class="whitespace-nowrap">
                          @if (s.status === 'active') {
                            <span class="inline-flex items-center gap-1.5 font-semibold text-good"><span class="h-2 w-2 animate-pulse rounded-full bg-good"></span>Active now{{ s.currentPage ? ' · ' + s.currentPage : '' }}</span>
                          } @else {
                            {{ stamp(s.endedAt ?? s.lastSeenAt) }}
                            @if (s.status === 'closed') { <span class="ml-2 rounded-full border border-warn/30 bg-warn-wash px-2 py-px text-[11px] font-semibold text-warn" title="The browser was closed or the connection was lost, with no sign-out">no sign-out</span> }
                          }
                        </td>
                        <td class="whitespace-nowrap font-semibold tabular-nums">{{ dur(s.signedInSeconds) }}</td>
                        <td class="whitespace-nowrap tabular-nums">{{ dur(s.pageSeconds) }}</td>
                        <td><span class="inline-flex items-center gap-1.5 whitespace-nowrap"><lucide-icon [img]="deviceIcon(s.deviceType)" class="h-4 w-4 text-ink-muted" aria-hidden="true"></lucide-icon>{{ device(s) }}</span></td>
                        <td class="whitespace-nowrap font-mono text-xs">{{ s.ip || '–' }}</td>
                        <td class="whitespace-nowrap">{{ topPage(s) }}</td>
                      </tr>
                      @if (openId() === s.id) {
                        <tr class="ua-detail">
                          <td></td>
                          <td [attr.colspan]="showClient() ? 10 : 9">
                            <div class="grid gap-6 pb-2 pt-1 md:grid-cols-[2fr_1fr]">
                              <div>
                                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">Time on each module</h3>
                                @if (s.pages.length === 0) {
                                  <p class="text-sm text-ink-muted">No module time recorded.</p>
                                } @else {
                                  <ul class="space-y-1.5">
                                    @for (p of shares(s); track p.page) {
                                      <li class="grid grid-cols-[minmax(7rem,12rem)_5rem_1fr_3rem_6rem] items-center gap-3 text-sm">
                                        <span class="truncate font-semibold">{{ p.page }}</span>
                                        <span class="tabular-nums">{{ dur(p.seconds) }}</span>
                                        <span class="h-2 rounded-full border border-line bg-surface"><span class="block h-full rounded-full bg-red" [style.width.%]="p.pct < 2 ? 2 : p.pct"></span></span>
                                        <span class="text-ink-muted">{{ p.pct }}%</span>
                                        <span class="text-ink-muted">opened {{ p.visits }}×</span>
                                      </li>
                                    }
                                  </ul>
                                }
                              </div>
                              <div>
                                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">Device</h3>
                                <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                                  <dt class="text-ink-muted">Browser</dt><dd>{{ s.browser || '–' }}</dd>
                                  <dt class="text-ink-muted">System</dt><dd>{{ s.os || '–' }}</dd>
                                  <dt class="text-ink-muted">Type</dt><dd>{{ s.deviceType || '–' }}</dd>
                                  <dt class="text-ink-muted">Screen</dt><dd>{{ s.screen || '–' }}</dd>
                                  <dt class="text-ink-muted">IP address</dt><dd class="font-mono text-xs">{{ s.ip || '–' }}</dd>
                                  <dt class="text-ink-muted">Last seen</dt><dd>{{ stamp(s.lastSeenAt) }}</dd>
                                  @if (map(s); as url) {
                                    <dt class="text-ink-muted">Location</dt>
                                    <dd class="inline-flex items-center gap-1.5">
                                      <span [class.font-mono]="!s.city && !s.state && !s.country" class="text-xs tabular-nums" [title]="latLng(s)">{{ place(s) }}</span>
                                      <a class="inline-flex h-6 w-6 items-center justify-center rounded text-red hover:bg-red-wash" [href]="url" target="_blank" rel="noopener noreferrer" aria-label="Open on map" title="Open on map"><lucide-icon [img]="icons.pin" class="h-4 w-4" aria-hidden="true"></lucide-icon></a>
                                    </dd>
                                  }
                                </dl>
                              </div>
                            </div>
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
              <div class="flex flex-wrap items-center gap-3 px-4 py-3 text-sm text-ink-muted">
                <span>Showing {{ shownSessions().length }} of {{ sessions().length }} loaded sign-ins. Click a row for the modules and device. The other tabs open the same way.</span>
                @if (nextCursor() !== null) {
                  <button type="button" class="btn btn-secondary ml-auto" (click)="loadMore()" [disabled]="loadingMore()">{{ loadingMore() ? 'Loading…' : 'Show more' }}</button>
                }
              </div>
            }
          } @else if (tab() === 'users') {
            @if (userRows().length === 0) { <ui-empty title="No users" text="Nobody signed in during this period." [icon]="icons.users" /> }
            @else {
              <div class="overflow-auto">
                <table class="ua-table">
                  <thead><tr><th></th><th>User</th><th>Role</th><th>Sign-ins</th><th>Time in modules</th><th>Average per sign-in</th><th>Last seen</th><th>Now</th></tr></thead>
                  <tbody>
                    @for (u of userRows(); track u.userId) {
                      <tr class="ua-row" [class.ua-row--open]="openUser() === u.userId" (click)="openUser.set(openUser() === u.userId ? null : u.userId)">
                        <td class="w-7 text-ink-muted"><lucide-icon [img]="openUser() === u.userId ? icons.down : icons.right" class="h-3.5 w-3.5" aria-hidden="true"></lucide-icon></td>
                        <td><span class="font-semibold text-ink">{{ u.fullName }}</span><div class="text-xs text-ink-muted">{{ u.userName }}</div></td>
                        <td><span class="inline-block rounded-full border border-line bg-canvas px-2 py-px text-xs font-semibold">{{ role(u.role) }}</span></td>
                        <td>{{ u.signIns }}</td>
                        <td class="whitespace-nowrap tabular-nums">{{ dur(u.pageSeconds) }}</td>
                        <td class="whitespace-nowrap tabular-nums">{{ dur(u.signIns > 0 ? u.pageSeconds / u.signIns : 0) }}</td>
                        <td class="whitespace-nowrap">{{ stamp(u.lastSeenAt) }}</td>
                        <td>
                          @if (activeUsers().has(u.userId)) { <span class="inline-flex items-center gap-1.5 font-semibold text-good"><span class="h-2 w-2 animate-pulse rounded-full bg-good"></span>Active</span> }
                          @else { <span class="text-ink-muted">Offline</span> }
                        </td>
                      </tr>
                      @if (openUser() === u.userId) {
                        <tr class="ua-detail">
                          <td></td>
                          <td colspan="7">
                            <div class="grid gap-6 pb-2 pt-1 md:grid-cols-[1fr_2fr]">
                              <div>
                                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">Time on each module</h3>
                                <ng-container [ngTemplateOutlet]="moduleBars" [ngTemplateOutletContext]="{ $implicit: mergedOf(userSessions(u.userId)) }" />
                              </div>
                              <div>
                                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">Sign-ins</h3>
                                <ng-container [ngTemplateOutlet]="signinList" [ngTemplateOutletContext]="{ $implicit: userSessions(u.userId) }" />
                              </div>
                            </div>
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
            }
          } @else if (tab() === 'pages') {
            @if (pageRows().length === 0) { <ui-empty title="No module time yet" text="Time in each module is recorded while people use the app." [icon]="icons.clock" /> }
            @else {
              <div class="overflow-auto">
                <table class="ua-table">
                  <thead><tr><th></th><th>Module</th><th>Time open</th><th>Share</th><th>Times opened</th><th>Per visit</th></tr></thead>
                  <tbody>
                    @for (p of pageRows(); track p.page) {
                      <tr class="ua-row" [class.ua-row--open]="openPage() === p.page" (click)="openPage.set(openPage() === p.page ? null : p.page)">
                        <td class="w-7 text-ink-muted"><lucide-icon [img]="openPage() === p.page ? icons.down : icons.right" class="h-3.5 w-3.5" aria-hidden="true"></lucide-icon></td>
                        <td class="font-semibold text-ink">{{ p.page }}</td>
                        <td class="whitespace-nowrap tabular-nums">{{ dur(p.seconds) }}</td>
                        <td class="whitespace-nowrap">
                          <span class="mr-2 inline-block h-2 w-40 overflow-hidden rounded-full border border-line bg-canvas align-middle"><span class="block h-full rounded-full bg-red" [style.width.%]="pageShare(p.seconds) < 2 ? 2 : pageShare(p.seconds)"></span></span>
                          <span class="text-ink-muted">{{ pageShare(p.seconds) }}%</span>
                        </td>
                        <td>{{ p.visits }}</td>
                        <td class="whitespace-nowrap tabular-nums">{{ p.visits > 0 ? dur(p.seconds / p.visits) : '–' }}</td>
                      </tr>
                      @if (openPage() === p.page) {
                        <tr class="ua-detail">
                          <td></td>
                          <td colspan="5">
                            <div class="pb-2 pt-1">
                              <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">Who used {{ p.page }}</h3>
                              <ng-container [ngTemplateOutlet]="people" [ngTemplateOutletContext]="{ $implicit: moduleUsers(p.page), mode: 'module' }" />
                              @if (partial()) { <p class="mt-2 text-xs text-ink-muted">Based on the sign-ins loaded so far; press “Show more” on the Sign-ins tab to load older ones.</p> }
                            </div>
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
            }
          } @else {
            @if (ipRows().length === 0) { <ui-empty title="No IP addresses" text="Nobody signed in during this period." [icon]="icons.users" /> }
            @else {
              <div class="overflow-auto">
                <table class="ua-table">
                  <thead><tr><th></th><th>IP address</th><th>Sign-ins</th><th>Users</th><th>Last seen</th></tr></thead>
                  <tbody>
                    @for (i of ipRows(); track i.ip) {
                      <tr class="ua-row" [class.ua-row--open]="openIp() === i.ip" (click)="openIp.set(openIp() === i.ip ? null : i.ip)">
                        <td class="w-7 text-ink-muted"><lucide-icon [img]="openIp() === i.ip ? icons.down : icons.right" class="h-3.5 w-3.5" aria-hidden="true"></lucide-icon></td>
                        <td class="font-mono text-xs">{{ i.ip }}</td>
                        <td>{{ i.signIns }}</td>
                        <td>{{ i.users }}</td>
                        <td class="whitespace-nowrap">{{ stamp(i.lastSeenAt) }}</td>
                      </tr>
                      @if (openIp() === i.ip) {
                        <tr class="ua-detail">
                          <td></td>
                          <td colspan="4">
                            <div class="grid gap-6 pb-2 pt-1 md:grid-cols-[1fr_2fr]">
                              <div>
                                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">Who signed in from here</h3>
                                <ng-container [ngTemplateOutlet]="people" [ngTemplateOutletContext]="{ $implicit: ipUsers(i.ip), mode: 'ip' }" />
                              </div>
                              <div>
                                <h3 class="mb-2 text-xs font-bold uppercase tracking-wider text-ink-muted">Sign-ins</h3>
                                <ng-container [ngTemplateOutlet]="signinList" [ngTemplateOutletContext]="{ $implicit: ipSessions(i.ip) }" />
                              </div>
                            </div>
                            @if (partial()) { <p class="pb-2 text-xs text-ink-muted">Based on the sign-ins loaded so far; press “Show more” on the Sign-ins tab to load older ones.</p> }
                          </td>
                        </tr>
                      }
                    }
                  </tbody>
                </table>
              </div>
            }
          }
          @if (hiddenCount() > 0 && (tab() === 'pages' || tab() === 'ips')) {
            <p class="border-t border-line px-4 py-2 text-xs text-ink-muted">This view counts everyone. The roles and users you unticked only change the Sign-ins and By user views and the numbers above.</p>
          }
        </ui-card>


        <!-- Shared pieces of the row breakdowns -->
        <ng-template #moduleBars let-list>
          @if (list.length === 0) {
            <p class="text-sm text-ink-muted">No module time recorded.</p>
          } @else {
            <ul class="space-y-1.5">
              @for (p of list; track p.page) {
                <li class="grid grid-cols-[minmax(6rem,10rem)_4.5rem_1fr_3rem_5rem] items-center gap-3 text-sm">
                  <span class="truncate font-semibold">{{ p.page }}</span>
                  <span class="tabular-nums">{{ dur(p.seconds) }}</span>
                  <span class="h-2 rounded-full border border-line bg-surface"><span class="block h-full rounded-full bg-red" [style.width.%]="p.pct < 2 ? 2 : p.pct"></span></span>
                  <span class="text-ink-muted">{{ p.pct }}%</span>
                  <span class="text-ink-muted">opened {{ p.visits }}×</span>
                </li>
              }
            </ul>
          }
        </ng-template>

        <ng-template #signinList let-list>
          @if (list.length === 0) {
            <p class="text-sm text-ink-muted">No sign-ins loaded.</p>
          } @else {
            <div class="overflow-auto rounded-lg border border-line bg-surface">
              <table class="ua-table">
                <thead><tr><th>Signed in</th><th>Signed out</th><th>For</th><th>In modules</th><th>Device</th><th>IP address</th><th>Most used</th></tr></thead>
                <tbody>
                  @for (s of list; track s.id) {
                    <tr>
                      <td class="whitespace-nowrap">{{ stamp(s.loginAt) }}</td>
                      <td class="whitespace-nowrap">@if (s.status === 'active') { <span class="font-semibold text-good">Active now</span> } @else { {{ stamp(s.endedAt ?? s.lastSeenAt) }} }</td>
                      <td class="whitespace-nowrap tabular-nums">{{ dur(s.signedInSeconds) }}</td>
                      <td class="whitespace-nowrap tabular-nums">{{ dur(s.pageSeconds) }}</td>
                      <td class="whitespace-nowrap">{{ device(s) }}</td>
                      <td class="whitespace-nowrap font-mono text-xs">{{ s.ip || '–' }}</td>
                      <td class="whitespace-nowrap">{{ topPage(s) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            @if (partial()) { <p class="mt-2 text-xs text-ink-muted">Based on the sign-ins loaded so far; press “Show more” on the Sign-ins tab to load older ones.</p> }
          }
        </ng-template>

        <ng-template #people let-list let-mode="mode">
          @if (list.length === 0) {
            <p class="text-sm text-ink-muted">Nobody in the sign-ins loaded so far.</p>
          } @else {
            <div class="overflow-auto rounded-lg border border-line bg-surface">
              <table class="ua-table">
                @if (mode === 'module') {
                  <thead><tr><th>User</th><th>Role</th><th>Sign-ins</th><th>Time open</th><th>Times opened</th><th>Per visit</th></tr></thead>
                } @else {
                  <thead><tr><th>User</th><th>Role</th><th>Sign-ins</th><th>Devices</th><th>Last seen</th></tr></thead>
                }
                <tbody>
                  @for (r of list; track r.userId) {
                    <tr>
                      <td><span class="font-semibold text-ink">{{ r.fullName }}</span><div class="text-xs text-ink-muted">{{ r.userName }}</div></td>
                      <td><span class="inline-block rounded-full border border-line bg-canvas px-2 py-px text-xs font-semibold">{{ role(r.role) }}</span></td>
                      <td>{{ r.signIns }}</td>
                      @if (mode === 'module') {
                        <td class="whitespace-nowrap tabular-nums">{{ dur(r.seconds) }}</td>
                        <td>{{ r.visits }}</td>
                        <td class="whitespace-nowrap tabular-nums">{{ r.visits > 0 ? dur(r.seconds / r.visits) : '–' }}</td>
                      } @else {
                        <td>{{ r.devices }}</td>
                        <td class="whitespace-nowrap">{{ stamp(r.lastSeenAt) }}</td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </ng-template>

        <p class="text-xs text-ink-muted">
          "Signed in for" runs from sign-in to sign-out; if the browser was closed without signing out, it ends when the app was last heard from.
          "In modules" adds the time each module was open and in view. Time stops while the browser tab is hidden or nobody has used the mouse or keyboard for a few minutes. Modules you cannot open yourself are not shown.
        </p>
      }
    </div>
  `,
})
export class UserActivityPage {
  private readonly api = inject(ActivityApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly icons = { search: Search, refresh: RefreshCw, users: Users, clock: Clock, live: UserCheck, check: UserCheck, pin: MapPin, tree: ListTree, down: ChevronDown, right: ChevronRight };
  protected readonly emptySet: ReadonlySet<number> = new Set<number>();
  private readonly treeBox = viewChild<ElementRef<HTMLElement>>('treeBox');
  protected readonly periods = PERIODS;

  protected readonly period = signal<Period>('today');
  protected readonly range = signal(periodRange(1));
  protected readonly app = signal('');
  /** A superuser can look at one client; empty = every client. */
  protected readonly clientId = signal('');
  /** Users unticked in the "Roles & users" list (everyone else is shown, so anyone new is shown too). */
  protected readonly off = signal<ReadonlySet<number>>(new Set<number>());
  /** Users already listed once: their tick is the viewer's choice from then on (see hideNewSuperusers). */
  private readonly seenUsers = new Set<number>();
  protected readonly treeOpen = signal(false);
  protected readonly folded = signal<ReadonlySet<string>>(new Set<string>());
  protected readonly openId = signal<number | null>(null);
  /** The row opened on the By user, By module and By IP address tabs. */
  protected readonly openUser = signal<number | null>(null);
  protected readonly openPage = signal<string | null>(null);
  protected readonly openIp = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly tab = signal('signins');

  protected readonly summary = signal<ActivitySummary | null>(null);
  protected readonly sessions = signal<ActivitySession[]>([]);
  protected readonly nextCursor = signal<number | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadingMore = signal(false);
  protected readonly error = signal(false);
  protected readonly forbidden = signal(false);

  private readonly refreshTick = signal(0);
  private readonly query = computed<ActivityQuery>(() => ({
    from: this.range().from,
    to: this.range().to,
    app: this.app() || undefined,
    clientId: this.clientId() ? Number(this.clientId()) : undefined,
  }));

  protected readonly appOptions = computed<Opt[]>(() => {
    const apps = new Set([...KNOWN_APPS, ...this.sessions().map(s => s.app).filter((a): a is string => !!a)]);
    return [...apps].sort().map(a => ({ value: a, label: a }));
  });
  protected readonly clientOptions = computed<Opt[]>(() =>
    (this.summary()?.clients ?? []).map(c => ({ value: String(c.clientId), label: `${c.name || 'Client ' + c.clientId} (${c.signIns})` }))
  );
  protected readonly showClient = computed(() => this.clientOptions().length > 0);
  protected readonly groups = computed<RoleGroup[]>(() => roleGroups(this.summary()?.byUser ?? []));
  protected readonly userCount = computed(() => (this.summary()?.byUser ?? []).length);
  protected readonly hiddenCount = computed(() => (this.summary()?.byUser ?? []).filter(u => this.off().has(u.userId)).length);
  protected readonly activeUsers = computed(() => new Set(this.sessions().filter(s => s.status === 'active').map(s => s.userId)));

  protected readonly shownSessions = computed(() => this.sessions().filter(s => !this.off().has(s.userId) && matchesSearch(s, this.search())));
  protected readonly userRows = computed(() => (this.summary()?.byUser ?? []).filter(u => !this.off().has(u.userId) && this.matchText([u.fullName, u.userName, u.role])));
  protected readonly pageRows = computed(() => (this.summary()?.byPage ?? []).filter(p => this.matchText([p.page])));
  protected readonly ipRows = computed(() => (this.summary()?.byIp ?? []).filter(i => this.matchText([i.ip])));
  protected readonly tabs = computed<TabItem[]>(() => [
    { id: 'signins', label: 'Sign-ins', count: this.kpiSignIns() },
    { id: 'users', label: 'By user', count: this.summary() ? this.userCount() - this.hiddenCount() : null },
    { id: 'pages', label: 'By module', count: this.summary()?.byPage.length ?? null },
    { id: 'ips', label: 'By IP address', count: this.summary()?.byIp.length ?? null },
  ]);
  private readonly kpiSignIns = computed(() => {
    const s = this.summary();
    if (!s) return null;
    return this.hiddenCount() === 0 ? s.signIns : s.byUser.filter(u => !this.off().has(u.userId)).reduce((n, u) => n + u.signIns, 0);
  });
  /** The numbers at the top: the server's totals, or worked out from the users still ticked. */
  protected readonly kpi = computed(() => {
    const s = this.summary();
    if (!s) return { activeNow: '–', signIns: '–', users: '–', total: '–', average: '–' };
    if (this.hiddenCount() === 0) {
      return { activeNow: String(s.activeNow), signIns: String(s.signIns), users: String(s.users), total: duration(s.totalPageSeconds), average: duration(s.avgPageSecondsPerSession) };
    }
    const on = s.byUser.filter(u => !this.off().has(u.userId));
    const signIns = on.reduce((n, u) => n + u.signIns, 0);
    const seconds = on.reduce((n, u) => n + u.pageSeconds, 0);
    const active = new Set(this.sessions().filter(x => x.status === 'active' && !this.off().has(x.userId)).map(x => x.userId)).size;
    return { activeNow: String(active), signIns: String(signIns), users: String(on.length), total: duration(seconds), average: duration(signIns > 0 ? seconds / signIns : 0) };
  });
  protected readonly rangeLabel = computed(() => (this.range().from === this.range().to ? dayText(this.range().from) : `${dayText(this.range().from)} – ${dayText(this.range().to)}`));
  protected readonly rangeText = computed(() => (this.range().from === this.range().to ? this.range().from : `${this.range().from} to ${this.range().to}`));

  constructor() {
    // Reload when a filter changes, when Refresh is pressed, and once a minute.
    combineLatest([toObservable(this.query), toObservable(this.refreshTick)])
      .pipe(
        tap(() => this.loading.set(true)),
        switchMap(([q]) =>
          combineLatest([this.api.summary(q), this.api.sessions(q, null)]).pipe(
            tap(() => {
              this.error.set(false);
              this.forbidden.set(false);
            }),
            catchError((e: unknown) => {
              this.forbidden.set(e instanceof HttpErrorResponse && e.status === 403);
              this.error.set(!(e instanceof HttpErrorResponse && e.status === 403));
              return of(null);
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(res => {
        this.loading.set(false);
        if (!res) return;
        this.hideNewSuperusers(res[0].byUser);
        this.summary.set(res[0]);
        this.sessions.set(res[1].sessions);
        this.nextCursor.set(res[1].nextCursor);
      });
    timer(REFRESH_MS, REFRESH_MS).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.refreshTick.update(n => n + 1));
  }

  /**
   * SUPERUSER accounts start unticked in "Roles & users", so the report shows the people being watched without the
   * viewer having to untick themselves every time. Only users seen for the first time: once listed, ticking them
   * again (or "Select all") is kept across refreshes.
   */
  private hideNewSuperusers(users: { userId: number; role: string | null }[]): void {
    const add = users.filter(u => !this.seenUsers.has(u.userId) && (u.role ?? '').trim().toUpperCase() === 'SUPERUSER');
    for (const u of users) this.seenUsers.add(u.userId);
    if (add.length) this.off.update(o => new Set([...o, ...add.map(u => u.userId)]));
  }

  protected refresh(): void {
    this.refreshTick.update(n => n + 1);
  }

  protected setPeriod(p: Exclude<Period, 'custom'>): void {
    this.period.set(p);
    this.range.set(periodRange(PERIODS.find(x => x.id === p)!.days));
  }

  protected setCustom(r: DateRange): void {
    if (!r.from || !r.to) return;
    this.period.set('custom');
    this.range.set({ from: r.from, to: r.to > istToday() ? istToday() : r.to });
  }

  protected loadMore(): void {
    const cursor = this.nextCursor();
    if (cursor === null || this.loadingMore()) return;
    this.loadingMore.set(true);
    this.api.sessions(this.query(), cursor).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: r => {
        this.sessions.update(list => [...list, ...r.sessions]);
        this.nextCursor.set(r.nextCursor);
        this.loadingMore.set(false);
      },
      error: () => this.loadingMore.set(false),
    });
  }

  private matchText(parts: (string | null | undefined)[]): boolean {
    const q = this.search().trim().toLowerCase();
    return !q || parts.some(p => (p ?? '').toLowerCase().includes(q));
  }

  protected toggle(id: number): void {
    this.openId.update(cur => (cur === id ? null : id));
  }

  protected toggleUser(id: number): void {
    this.off.update(o => { const n = new Set(o); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  protected roleOn(g: RoleGroup): number {
    return g.users.filter(u => !this.off().has(u.id)).length;
  }

  protected toggleRole(g: RoleGroup): void {
    const allOn = this.roleOn(g) === g.users.length;
    this.off.update(o => { const n = new Set(o); for (const u of g.users) { if (allOn) n.add(u.id); else n.delete(u.id); } return n; });
  }

  protected clearAll(): void {
    this.off.set(new Set((this.summary()?.byUser ?? []).map(u => u.userId)));
  }

  protected fold(role: string): void {
    this.folded.update(f => { const n = new Set(f); if (n.has(role)) n.delete(role); else n.add(role); return n; });
  }

  /** Closes the "Roles & users" list on a click anywhere outside it, or on Escape. */
  @HostListener('document:mousedown', ['$event'])
  protected onDocumentDown(e: MouseEvent): void {
    if (this.treeOpen() && !this.treeBox()?.nativeElement.contains(e.target as Node)) this.treeOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    this.treeOpen.set(false);
  }

  protected deviceIcon = (type: string | null) => ({ mobile: Smartphone, tablet: Tablet, desktop: Monitor })[deviceKind(type)];
  protected topPage = (s: ActivitySession): string => {
    const p = pageShares(s.pages)[0];
    return p ? `${p.page} (${duration(p.seconds)})` : '–';
  };
  protected shares = (s: ActivitySession) => pageShares(s.pages);
  /** The breakdowns are worked out from the sign-ins loaded in this screen (50 at a time, more with "Show more"). */
  protected readonly partial = computed(() => this.nextCursor() !== null);
  protected userSessions = (userId: number) => sessionsOfUser(this.sessions(), userId);
  protected ipSessions = (ip: string) => sessionsOfIp(this.sessions(), ip);
  protected mergedOf = mergedShares;
  protected moduleUsers = (page: string) => usersOfModule(this.sessions(), page);
  protected ipUsers = (ip: string) => usersOfIp(this.sessions(), ip);
  protected pageShare = (seconds: number): number => share(seconds, this.summary()?.totalPageSeconds ?? 0);
  protected role = roleText;
  protected stamp = istStamp;
  protected dur = duration;
  protected device = deviceText;
  protected map = mapsUrl;
  protected latLng = latLngText;
  protected place = placeText;
}
