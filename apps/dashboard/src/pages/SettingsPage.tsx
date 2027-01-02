import { useState, useEffect, useCallback } from "react";
import { useInsightFlare } from "@/contexts/InsightFlareContext";
import { posthog } from "@/lib/posthog";
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert01Icon as AlertTriangle, Building04Icon as Building2, Cancel01Icon as X, CheckmarkSquare01Icon as Check, CodeIcon as Code, ColorsIcon as Palette, Delete01Icon as Trash2, GlobalIcon as Globe, HardDriveIcon as HardDrive, Key01Icon as Key, Logout01Icon as LogOut, Mail01Icon as Mail, Message01Icon as MessageSquare, MonitorDotIcon as Monitor, Moon02Icon as Moon, Notification01Icon as Bell, PlusSignIcon as Plus, Search01Icon as Search, SecurityCheckIcon as Shield, ServerStack01Icon as Server, Settings01Icon as Settings, Sun02Icon as Sun, UserIcon as User, UserMultipleIcon as Users, UserAdd01Icon as UserPlus, WalletIcon as Wallet } from '@hugeicons/core-free-icons';
import { Loader2 } from "@/components/ui/loader2";
import { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogHeader, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useIsMobile } from "@/hooks/use-mobile";
import { useHoldInteraction } from "@/hooks/use-hold-interaction";
import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { settingsMenuItems } from "@/config/settingsConfig";
import { useNavigate, useLocation } from "react-router-dom";
import { useTheme } from "next-themes";
import { sfxIsEnabled, sfxSetEnabled, play as playSfx } from "@/lib/sfx";
import { toast } from "sonner";
import { useAuthFetch } from "@/hooks/useAuthFetch";
import { QRCodeSVG } from 'qrcode.react';
import { UserSearchDialog } from "@/components/UserSearchDialog";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Progress } from "@/components/ui/progress";
import { UsageSettings } from "@/components/settings/UsageSettings";
import { IntegrationsSettings } from "@/components/settings/IntegrationsSettings";
import { MCPSettings } from "@/components/settings/MCPSettings";
import { BillingSettings } from "@/components/settings/BillingSettings";
import { CloudOSToggle } from "@/components/cloudos/CloudOSToggle";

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
} from "@/components/ui/alert-dialog";
import { Drawer, DrawerContent } from "@/components/ui/drawer";

type Workspace = { id: string; name: string; avatar_url?: string; description?: string; role?: string; owner_id?: string };

// Account-level settings is the default view (the removed account/workspace toggle used to set this).
const settingsView: 'account' | 'workspace' = 'account';

export default function SettingsPage() {
  useDocumentTitle('Settings');
  const navigate = useNavigate();
  const location = useLocation();

  const [activeTab, setActiveTab] = useState<string | null>(() => {
    const params = new URLSearchParams(location.search);
    return params.get("tab") || "general";
  });

  const updateTab = (tab: string) => {
    setActiveTab(tab);
    navigate(`/settings?tab=${tab}`, { replace: true });
  };

  const [mobileOpen, setMobileOpen] = useState(false);

  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const [isCreatingWorkspaceLoading, setIsCreatingWorkspaceLoading] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [isSignOutDialogOpen, setIsSignOutDialogOpen] = useState(false);

  const confirmSignOut = async () => {
    // Call server-side logout to invalidate tokens + revoke RDS sessions
    try {
      const apiBase = import.meta.env.VITE_API_BASE || 'https://api.genofx.com';
      await fetch(`${apiBase}/api/auth/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${localStorage.getItem('genofx:token') || ''}`,
          'x-access-token': localStorage.getItem('genofx:accessToken') || '',
          'x-session-id': localStorage.getItem('genofx:sessionId') || '',
        },
      });
    } catch (err) {
      console.warn('[Logout] Server-side logout failed:', err);
    }

    // Clear all auth and profile related storage
    const keysToRemove = [
      'genofx:token', 'genofx:accessToken', 'genofx:refreshToken',
      'genofx:username', 'genofx:user', 'genofx:email', 'genofx:sessionId',
      'genofx:current_workspace_id', 'workspace:avatar',
      'profile:name', 'profile:username', 'profile:photo',
    ];
    keysToRemove.forEach(key => localStorage.removeItem(key));

    navigate('/auth/login');
    toast.success('Signed out successfully');
  };

  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [currentWorkspaceId, setCurrentWorkspaceId] = useState<string>(() => {
    return localStorage.getItem("genofx:current_workspace_id") || "";
  });

  useEffect(() => {
    const handleWorkspaceChange = (e: CustomEvent) => {
      if (e.detail?.id) {
        setCurrentWorkspaceId(e.detail.id);
      } else {
        // Fallback or reload
        const stored = localStorage.getItem("genofx:current_workspace_id");
        if (stored) setCurrentWorkspaceId(stored);
      }
    };
    window.addEventListener("GENOFX_WORKSPACE_CHANGED", handleWorkspaceChange as EventListener);
    return () => window.removeEventListener("GENOFX_WORKSPACE_CHANGED", handleWorkspaceChange as EventListener);
  }, []);
  const isMobile = useIsMobile();
  const authFetch = useAuthFetch();

  const createWorkspace = async () => {
    const name = newWorkspaceName.trim();
    if (!name || isCreatingWorkspaceLoading) return;

    setIsCreatingWorkspaceLoading(true);

    try {
      const response = await authFetch("/api/workspaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name })
      });

      // Check if the request was successful (2xx status)
      if (response.status >= 200 && response.status < 300) {
        let data;
        try {
          data = await response.json();
        } catch {
          // JSON parsing failed but request succeeded
          data = { workspace: null };
        }

        if (data.workspace) {
          // We have the workspace data - add it directly
          const newWorkspace = {
            id: data.workspace.id,
            name: data.workspace.name,
            avatar_url: data.workspace.avatar_url,
            role: 'owner' as const
          };
          setWorkspaces(prev => [...prev, newWorkspace]);
          setCurrentWorkspaceId(data.workspace.id);
          localStorage.setItem("genofx:current_workspace_id", data.workspace.id);
          window.dispatchEvent(new CustomEvent("GENOFX_WORKSPACE_CHANGED", { detail: { id: data.workspace.id } }));
        } else {
          // Request succeeded but no workspace data - fetch fresh list
          await fetchWorkspaces();
        }

        setIsCreatingWorkspace(false);
        setNewWorkspaceName("");
        toast.success("Workspace created successfully");
      } else {
        // Request failed
        let errorMessage = "Failed to create workspace";
        try {
          const errorData = await response.json();
          errorMessage = errorData.error || errorData.message || errorMessage;
        } catch {
          // Couldn't parse error response
        }
        toast.error(errorMessage);
      }
    } catch (error) {
      console.error('Create workspace error:', error);
      // Don't show error for unauthorized (handled by authFetch)
      if (error instanceof Error && error.message !== "Unauthorized") {
        toast.error("Network error - please try again");
      }
    } finally {
      setIsCreatingWorkspaceLoading(false);
    }
  };

  const deleteWorkspace = async (id: string) => {
    if (workspaces.length <= 1) {
      toast.error("Cannot delete the last workspace");
      return;
    }

    try {
      const response = await authFetch(`/api/workspaces/${id}`, {
        method: "DELETE"
      });

      if (response.ok) {
        const next = workspaces.filter((w) => w.id !== id);
        setWorkspaces(next);
        if (currentWorkspaceId === id) {
          setCurrentWorkspaceId(next[0]?.id || "");
        }
        toast.success("Workspace deleted");
      }
    } catch (error) {
      if (error instanceof Error && error.message !== "Unauthorized") {
        toast.error("Failed to delete workspace");
      }
    }
  }

  const leaveWorkspace = async (id: string) => {
    try {
      const response = await authFetch(`/api/workspaces/${id}/leave`, {
        method: "POST"
      });

      if (response.ok) {
        const next = workspaces.filter((w) => w.id !== id);
        setWorkspaces(next);
        if (currentWorkspaceId === id) {
          setCurrentWorkspaceId(next[0]?.id || "");
        }
        toast.success("Left workspace successfully");
      } else {
        const data = await response.json();
        toast.error(data.error || "Failed to leave workspace");
      }
    } catch (error) {
      toast.error("Failed to leave workspace");
    }
  };

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const t = params.get("tab");
      if (t) setActiveTab(t);
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const currentMenuItems = settingsMenuItems;
  const selectedItem = currentMenuItems.find((i) => i.id === activeTab);
  const fetchWorkspaces = useCallback(async () => {
    try {
      const response = await authFetch("/api/workspaces");

      if (response.ok) {
        const data = await response.json();

        if (data.workspaces && data.workspaces.length > 0) {
          setWorkspaces(data.workspaces);
          // Only set currentWorkspaceId if not already set or if the current one doesn't exist anymore
          setCurrentWorkspaceId(prev => {
            if (prev && data.workspaces.find((w: any) => w.id === prev)) return prev;
            return ""; // Don't auto-select
          });
        } else {

          // Fallback for new users
          setWorkspaces([{ id: "ws-1", name: "My Workspace" }]);
          setCurrentWorkspaceId(""); // Don't auto-select
        }
      } else {
        const errorText = await response.text();
      }
    } catch (error) {
      if (error instanceof Error && error.message !== "Unauthorized") {
        console.error("[SettingsPage] Error fetching workspaces:", error);
      }
    }
  }, [authFetch]);

  useEffect(() => {
    fetchWorkspaces();
    window.addEventListener("GENOFX_WORKSPACES_UPDATED", fetchWorkspaces);
    return () => window.removeEventListener("GENOFX_WORKSPACES_UPDATED", fetchWorkspaces);
  }, [fetchWorkspaces]);

  return (
    <div className={`flex w-full bg-background text-foreground flex-col ${isMobile ? 'min-h-[calc(100vh-4rem)]' : 'h-[calc(100vh-4rem)] overflow-hidden'}`}>
      {/* Mobile Header */}
      <div className="lg:hidden flex items-center justify-between p-4 border-b border-border/40 bg-background sticky top-0 z-30">
        <h1 className="text-base font-semibold ">Settings</h1>
      </div>

      <div className={`flex-1 flex relative ${isMobile ? '' : 'overflow-hidden'}`}>
        {isMobile ? (
          /* Mobile View Content - Body Scroll */
          <div className="flex-1 p-4 flex flex-col gap-4 pb-20">
            <div className="rounded-[24px] border border-border/40 bg-background/50 p-4 shadow-sm flex flex-col gap-4">
              <nav className="grid grid-cols-1 gap-1">
                {currentMenuItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => { updateTab(item.id); setMobileOpen(true); }}
                      className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded-[10px] text-[13px] font-medium transition-colors ${isActive ? 'bg-muted border border-border/50 text-foreground' : 'text-muted-foreground hover:bg-muted/50 active:bg-muted'}`}
                    >
                      <HugeiconsIcon icon={Icon} className={`h-4 w-4 ${isActive ? 'text-foreground' : 'text-muted-foreground'}`} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
                {/* Sign Out Button */}
                <button
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 rounded-[10px] text-[13px] font-medium transition-colors text-red-500 hover:bg-red-500/5 active:bg-red-500/10"
                  onClick={() => setIsSignOutDialogOpen(true)}
                >
                  <HugeiconsIcon icon={LogOut} className="h-4 w-4" />
                  <span>Sign Out</span>
                </button>
              </nav>
            </div>
          </div>
        ) : (
          /* Desktop View Content */
          <>
            <aside className="w-72 xl:w-80 flex-shrink-0 border-r border-border/40 bg-background/40  p-6 flex flex-col gap-8 overflow-y-auto">
              <div className="flex flex-col gap-6">
                {/* Header */}
                <div className="p-1">
                  <h2 className="text-lg font-semibold ">Settings</h2>
                  <p className="text-xs text-muted-foreground mt-0.5">Manage your account</p>
                </div>

                {/* Navigation */}
                <nav className="flex flex-col gap-1 mt-2">
                  {currentMenuItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => updateTab(item.id)}
                        className={`group w-full flex items-center gap-2.5 px-3 py-1.5 rounded-[10px] text-[13px] transition-all duration-200 ${isActive
                          ? "bg-primary text-primary-foreground shadow-md shadow-primary/20 font-semibold"
                          : "text-muted-foreground hover:bg-muted hover:text-foreground"
                          }`}
                      >
                        <HugeiconsIcon icon={Icon} className={`h-4 w-4 transition-transform group-hover:scale-105 ${isActive ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground"}`} />
                        <span className="font-medium">{item.label}</span>
                        {isActive && <div className="ml-auto h-1.5 w-1.5 rounded-full bg-white/80" />}
                      </button>
                    );
                  })}
                  <button
                    className={`group w-full flex items-center gap-2.5 px-3 py-1.5 rounded-[10px] text-[13px] transition-all duration-200 text-muted-foreground hover:text-red-500 hover:bg-red-500/5`}
                    onClick={() => setIsSignOutDialogOpen(true)}
                  >
                    <HugeiconsIcon icon={LogOut} className="h-4 w-4 transition-transform group-hover:scale-105" />
                    <span className="font-medium">Sign Out</span>
                  </button>
                </nav>
              </div>
            </aside>

            {/* Content Area */}
            <main className={`flex-1 ${isMobile ? '' : 'overflow-y-auto'} bg-background/40 relative`}>
              <div className="h-full w-full max-w-[1400px] mx-auto p-6 lg:p-12 xl:p-16">
                <div className="animate-in fade-in slide-in-from-bottom-2 duration-500">
                  {(!activeTab || activeTab === "general") && (
                    <AccountGeneralSettings currentWorkspaceId={currentWorkspaceId} workspaces={workspaces} />
                  )}
                  {activeTab === "security" && <SecuritySettings />}
                  {activeTab === "billing" && (
                    <BillingSettings />
                  )}
                  {activeTab === "usage" && (
                    <UsageSettings currentWorkspaceId={currentWorkspaceId} />
                  )}
                  {activeTab === "members" && (
                    <TeamSettings
                      currentWorkspaceId={currentWorkspaceId}
                    />
                  )}
                  {activeTab === "notifications" && <NotificationsSettings />}
                  {activeTab === "appearance" && <AppearanceSettings />}
                  {activeTab === "accessibility" && <AccessibilitySettings />}
                  {activeTab === "support" && <SupportSettings />}
                  {activeTab === "workspaces" && (
                    <AllWorkspacesSettings
                      workspaces={workspaces}
                      currentWorkspaceId={currentWorkspaceId}
                      setCurrentWorkspaceId={setCurrentWorkspaceId}
                      onCreate={() => setIsCreatingWorkspace(true)}
                      onDelete={deleteWorkspace}
                      onLeave={leaveWorkspace}
                    />
                  )}
                  {activeTab === "payments" && (
                    <PaymentsSettings
                      workspaces={workspaces}
                      currentWorkspaceId={currentWorkspaceId}
                      setCurrentWorkspaceId={setCurrentWorkspaceId}
                    />
                  )}
                  {activeTab === "integrations" && <IntegrationsSettings />}
                  {activeTab === "mcp" && <MCPSettings />}
                </div>
              </div>
            </main>
          </>
        )}
      </div>

      {/* Shared Modals */}
      <AlertDialog open={isSignOutDialogOpen} onOpenChange={setIsSignOutDialogOpen}>
        <AlertDialogContent className="rounded-[24px] border-border/40 max-w-[400px] p-6 shadow-2xl  bg-background/95 z-[9999]">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-xl font-semibold">Sign out of Genofx?</AlertDialogTitle>
            <AlertDialogDescription className="text-sm leading-relaxed pt-2">
              Are you sure you want to sign out? You'll need to enter your credentials again to access your personal account and shared workspaces.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 pt-6">
            <AlertDialogCancel className="rounded-[12px] h-11 px-6 font-semibold border-border/40 hover:bg-muted/50 transition-colors">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmSignOut}
              className="rounded-[12px] h-11 px-6 bg-red-500 hover:bg-red-600 text-white border-none font-semibold transition-all shadow-md shadow-red-500/20 active:scale-95"
            >
              Sign Out
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Create Workspace Dialog */}
      <Dialog open={isCreatingWorkspace} onOpenChange={setIsCreatingWorkspace}>
        <DialogContent className="sm:max-w-[425px] rounded-[24px] z-[9999]">
          <DialogHeader>
            <DialogTitle>Create Workspace</DialogTitle>
            <DialogDescription>
              Create a new workspace to collaborate with your team.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="name" className="text-right">
                Name
              </Label>
              <Input
                id="name"
                value={newWorkspaceName}
                onChange={(e) => setNewWorkspaceName(e.target.value)}
                className="col-span-3 rounded-[12px]"
                placeholder="Acme Corp"
                maxLength={50}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreatingWorkspace(false)} className="rounded-[12px]" disabled={isCreatingWorkspaceLoading}>Cancel</Button>
            <Button onClick={createWorkspace} className="rounded-[12px]" disabled={!newWorkspaceName.trim() || isCreatingWorkspaceLoading}>
              {isCreatingWorkspaceLoading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
              {isCreatingWorkspaceLoading ? "Creating..." : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mobile Settings Detail Drawer */}
      {isMobile && (
        <Drawer open={mobileOpen} onOpenChange={setMobileOpen}>
          <DrawerContent className="h-[92vh] max-h-[92vh] rounded-t-[20px] bg-background">
            <div className="p-4 border-b border-border/40 flex items-center justify-between bg-muted/5 z-20 relative">
              <div className="flex items-center gap-3">
                {selectedItem && (
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-primary/10 rounded-lg">
                      <HugeiconsIcon icon={selectedItem.icon} className="h-4 w-4 text-primary" />
                    </div>
                    <h2 className="text-base font-semibold">{selectedItem.label}</h2>
                  </div>
                )}
              </div>
              <Button size="icon" variant="ghost" onClick={() => setMobileOpen(false)} className="h-10 w-10 rounded-full hover:bg-muted/50">
                <HugeiconsIcon icon={X} className="h-5 w-5"  />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto">
              <div className="p-6 pb-20">
                {!activeTab && (
                  settingsView === 'account' ? (
                    <AccountGeneralSettings currentWorkspaceId={currentWorkspaceId} workspaces={workspaces} />
                  ) : (
                    <WorkspaceGeneralSettings currentWorkspaceId={currentWorkspaceId} workspaces={workspaces} onUpdate={fetchWorkspaces} onDelete={deleteWorkspace} />
                  )
                )}
                {activeTab === "general" && (
                  settingsView === 'account' ? (
                    <AccountGeneralSettings currentWorkspaceId={currentWorkspaceId} workspaces={workspaces} />
                  ) : (
                    <WorkspaceGeneralSettings currentWorkspaceId={currentWorkspaceId} workspaces={workspaces} onUpdate={fetchWorkspaces} onDelete={deleteWorkspace} />
                  )
                )}
                {activeTab === "members" && <TeamSettings currentWorkspaceId={currentWorkspaceId} />}
                {activeTab === "billing" && <BillingSettings />}
                {activeTab === "usage" && <UsageSettings currentWorkspaceId={currentWorkspaceId} />}
                {activeTab === "integrations" && <IntegrationsSettings />}
                {activeTab === "mcp" && <MCPSettings />}
                {activeTab === "workspaces" && (
                  <AllWorkspacesSettings
                    workspaces={workspaces}
                    currentWorkspaceId={currentWorkspaceId}
                    setCurrentWorkspaceId={setCurrentWorkspaceId}
                    onCreate={() => setIsCreatingWorkspace(true)}
                    onDelete={deleteWorkspace}
                    onLeave={leaveWorkspace}
                  />
                )}
                {activeTab === "notifications" && <NotificationsSettings />}
                {activeTab === "appearance" && <AppearanceSettings />}
                {activeTab === "accessibility" && <AccessibilitySettings />}
                {activeTab === "support" && <SupportSettings />}
                {activeTab === "payments" && <PaymentsSettings workspaces={workspaces} currentWorkspaceId={currentWorkspaceId} setCurrentWorkspaceId={setCurrentWorkspaceId} />}
              </div>
            </div>
          </DrawerContent>
        </Drawer>
      )}
    </div>
  );
}

function ProfileHeader() {
  const [profile, setProfile] = useState<any>(null);
  const authFetch = useAuthFetch();

  const fetchProfile = useCallback(async () => {
    try {
      const response = await authFetch("/api/profile");
      if (response.ok) {
        const data = await response.json();
        setProfile(data.user);
        // Sync to local storage for quick access in other components
        localStorage.setItem("profile:name", data.user.full_name);
        localStorage.setItem("profile:username", data.user.username);
        localStorage.setItem("profile:photo", data.user.avatar_url);
      }
    } catch (error) {
      if (error instanceof Error && error.message !== "Unauthorized") {
        console.error("Error fetching profile:", error);
      }
    }
  }, [authFetch]);

  useEffect(() => {
    fetchProfile();
    window.addEventListener("GENOFX_PROFILE_UPDATED", fetchProfile);
    return () => window.removeEventListener("GENOFX_PROFILE_UPDATED", fetchProfile);
  }, [fetchProfile]);

  return (
    <div className="flex items-center gap-3 w-full">
      <div className="relative">
        {profile?.avatar_url ? (
          <img src={profile.avatar_url} alt="Profile" className="h-12 w-12 rounded-[16px] object-cover border-2 border-border/50 shadow-sm" />
        ) : (
          <div className="h-12 w-12 rounded-[16px] bg-primary/10 flex items-center justify-center border-2 border-primary/20">
            <HugeiconsIcon icon={User} className="h-6 w-6 text-primary"  />
          </div>
        )}
        <div className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-green-500 border-2 border-background shadow-sm" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold truncate ">{profile?.full_name || "User"}</div>
        <div className="text-[11px] text-muted-foreground truncate font-medium">@{profile?.username || "user"}</div>
      </div>
    </div>
  );
}

function AccountGeneralSettings({
  currentWorkspaceId,
  workspaces
}: {
  currentWorkspaceId: string;
  workspaces: Workspace[];
}) {
  const navigate = useNavigate();
  const authFetch = useAuthFetch();
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirmationText, setDeleteConfirmationText] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  const [profileData, setProfileData] = useState({
    name: "",
    username: "",
    email: "",
    company: "",
    bio: "",
    website: "",
    phone: "",
    countryCode: "+1"
  });
  const [isLoadingProfile, setIsLoadingProfile] = useState(true);

  const [usernameStatus, setUsernameStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [emailStatus, setEmailStatus] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [originalUsername, setOriginalUsername] = useState("");
  const [originalEmail, setOriginalEmail] = useState("");
  const [lastCheckedUsername, setLastCheckedUsername] = useState("");
  const [lastCheckedEmail, setLastCheckedEmail] = useState("");

  // Email Change Flow
  const [isEmailChangeDialogOpen, setIsEmailChangeDialogOpen] = useState(false);
  const [isEmailVerifyDialogOpen, setIsEmailVerifyDialogOpen] = useState(false);
  const [emailChangePassword, setEmailChangePassword] = useState("");
  const [emailChangeConfirmed, setEmailChangeConfirmed] = useState(false);
  const [emailChangeCode, setEmailChangeCode] = useState("");
  const [isInitiatingEmailChange, setIsInitiatingEmailChange] = useState(false);
  const [isVerifyingEmailChange, setIsVerifyingEmailChange] = useState(false);
  const [pendingNewEmail, setPendingNewEmail] = useState("");

  const [profileFile, setProfileFile] = useState<File | null>(null);
  const [profilePreview, setProfilePreview] = useState<string | null>(null);

  const countries = [
    { name: "Afghanistan", code: "+93", iso: "AF" },
    { name: "Albania", code: "+355", iso: "AL" },
    { name: "Algeria", code: "+213", iso: "DZ" },
    { name: "Andorra", code: "+376", iso: "AD" },
    { name: "Angola", code: "+244", iso: "AO" },
    { name: "Antigua and Barbuda", code: "+1-268", iso: "AG" },
    { name: "Argentina", code: "+54", iso: "AR" },
    { name: "Armenia", code: "+374", iso: "AM" },
    { name: "Australia", code: "+61", iso: "AU" },
    { name: "Austria", code: "+43", iso: "AT" },
    { name: "Azerbaijan", code: "+994", iso: "AZ" },
    { name: "Bahamas", code: "+1-242", iso: "BS" },
    { name: "Bahrain", code: "+973", iso: "BH" },
    { name: "Bangladesh", code: "+880", iso: "BD" },
    { name: "Barbados", code: "+1-246", iso: "BB" },
    { name: "Belarus", code: "+375", iso: "BY" },
    { name: "Belgium", code: "+32", iso: "BE" },
    { name: "Belize", code: "+501", iso: "BZ" },
    { name: "Benin", code: "+229", iso: "BJ" },
    { name: "Bhutan", code: "+975", iso: "BT" },
    { name: "Bolivia", code: "+591", iso: "BO" },
    { name: "Bosnia and Herzegovina", code: "+387", iso: "BA" },
    { name: "Botswana", code: "+267", iso: "BW" },
    { name: "Brazil", code: "+55", iso: "BR" },
    { name: "Brunei", code: "+673", iso: "BN" },
    { name: "Bulgaria", code: "+359", iso: "BG" },
    { name: "Burkina Faso", code: "+226", iso: "BF" },
    { name: "Burundi", code: "+257", iso: "BI" },
    { name: "Cambodia", code: "+855", iso: "KH" },
    { name: "Cameroon", code: "+237", iso: "CM" },
    { name: "Canada", code: "+1", iso: "CA" },
    { name: "Cape Verde", code: "+238", iso: "CV" },
    { name: "Central African Republic", code: "+236", iso: "CF" },
    { name: "Chad", code: "+235", iso: "TD" },
    { name: "Chile", code: "+56", iso: "CL" },
    { name: "China", code: "+86", iso: "CN" },
    { name: "Colombia", code: "+57", iso: "CO" },
    { name: "Comoros", code: "+269", iso: "KM" },
    { name: "Congo (Brazzaville)", code: "+242", iso: "CG" },
    { name: "Congo (Kinshasa)", code: "+243", iso: "CD" },
    { name: "Costa Rica", code: "+506", iso: "CR" },
    { name: "Croatia", code: "+385", iso: "HR" },
    { name: "Cuba", code: "+53", iso: "CU" },
    { name: "Cyprus", code: "+357", iso: "CY" },
    { name: "Czech Republic", code: "+420", iso: "CZ" },
    { name: "Denmark", code: "+45", iso: "DK" },
    { name: "Djibouti", code: "+253", iso: "DJ" },
    { name: "Dominica", code: "+1-767", iso: "DM" },
    { name: "Dominican Republic", code: "+1-809", iso: "DO" },
    { name: "Ecuador", code: "+593", iso: "EC" },
    { name: "Egypt", code: "+20", iso: "EG" },
    { name: "El Salvador", code: "+503", iso: "SV" },
    { name: "Equatorial Guinea", code: "+240", iso: "GQ" },
    { name: "Eritrea", code: "+291", iso: "ER" },
    { name: "Estonia", code: "+372", iso: "EE" },
    { name: "Ethiopia", code: "+251", iso: "ET" },
    { name: "Fiji", code: "+679", iso: "FJ" },
    { name: "Finland", code: "+358", iso: "FI" },
    { name: "France", code: "+33", iso: "FR" },
    { name: "Gabon", code: "+241", iso: "GA" },
    { name: "Gambia", code: "+220", iso: "GM" },
    { name: "Georgia", code: "+995", iso: "GE" },
    { name: "Germany", code: "+49", iso: "DE" },
    { name: "Ghana", code: "+233", iso: "GH" },
    { name: "Greece", code: "+30", iso: "GR" },
    { name: "Grenada", code: "+1-473", iso: "GD" },
    { name: "Guatemala", code: "+502", iso: "GT" },
    { name: "Guinea", code: "+224", iso: "GN" },
    { name: "Guinea-Bissau", code: "+245", iso: "GW" },
    { name: "Guyana", code: "+592", iso: "GY" },
    { name: "Haiti", code: "+509", iso: "HT" },
    { name: "Honduras", code: "+504", iso: "HN" },
    { name: "Hungary", code: "+36", iso: "HU" },
    { name: "Iceland", code: "+354", iso: "IS" },
    { name: "India", code: "+91", iso: "IN" },
    { name: "Indonesia", code: "+62", iso: "ID" },
    { name: "Iran", code: "+98", iso: "IR" },
    { name: "Iraq", code: "+964", iso: "IQ" },
    { name: "Ireland", code: "+353", iso: "IE" },
    { name: "Italy", code: "+39", iso: "IT" },
    { name: "Jamaica", code: "+1-876", iso: "JM" },
    { name: "Japan", code: "+81", iso: "JP" },
    { name: "Jordan", code: "+962", iso: "JO" },
    { name: "Kazakhstan", code: "+7", iso: "KZ" },
    { name: "Kenya", code: "+254", iso: "KE" },
    { name: "Kiribati", code: "+686", iso: "KI" },
    { name: "Kuwait", code: "+965", iso: "KW" },
    { name: "Kyrgyzstan", code: "+996", iso: "KG" },
    { name: "Laos", code: "+856", iso: "LA" },
    { name: "Latvia", code: "+371", iso: "LV" },
    { name: "Lebanon", code: "+961", iso: "LB" },
    { name: "Lesotho", code: "+266", iso: "LS" },
    { name: "Liberia", code: "+231", iso: "LR" },
    { name: "Libya", code: "+218", iso: "LY" },
    { name: "Liechtenstein", code: "+423", iso: "LI" },
    { name: "Lithuania", code: "+370", iso: "LT" },
    { name: "Luxembourg", code: "+352", iso: "LU" },
    { name: "Macedonia", code: "+389", iso: "MK" },
    { name: "Madagascar", code: "+261", iso: "MG" },
    { name: "Malawi", code: "+265", iso: "MW" },
    { name: "Malaysia", code: "+60", iso: "MY" },
    { name: "Maldives", code: "+960", iso: "MV" },
    { name: "Mali", code: "+223", iso: "ML" },
    { name: "Malta", code: "+356", iso: "MT" },
    { name: "Marshall Islands", code: "+692", iso: "MH" },
    { name: "Mauritania", code: "+222", iso: "MR" },
    { name: "Mauritius", code: "+230", iso: "MU" },
    { name: "Mexico", code: "+52", iso: "MX" },
    { name: "Micronesia", code: "+691", iso: "FM" },
    { name: "Moldova", code: "+373", iso: "MD" },
    { name: "Monaco", code: "+377", iso: "MC" },
    { name: "Mongolia", code: "+976", iso: "MN" },
    { name: "Montenegro", code: "+382", iso: "ME" },
    { name: "Morocco", code: "+212", iso: "MA" },
    { name: "Mozambique", code: "+258", iso: "MZ" },
    { name: "Myanmar", code: "+95", iso: "MM" },
    { name: "Namibia", code: "+264", iso: "NA" },
    { name: "Nauru", code: "+674", iso: "NR" },
    { name: "Nepal", code: "+977", iso: "NP" },
    { name: "Netherlands", code: "+31", iso: "NL" },
    { name: "New Zealand", code: "+64", iso: "NZ" },
    { name: "Nicaragua", code: "+505", iso: "NI" },
    { name: "Niger", code: "+227", iso: "NE" },
    { name: "Nigeria", code: "+234", iso: "NG" },
    { name: "North Korea", code: "+850", iso: "KP" },
    { name: "Norway", code: "+47", iso: "NO" },
    { name: "Oman", code: "+968", iso: "OM" },
    { name: "Pakistan", code: "+92", iso: "PK" },
    { name: "Palau", code: "+680", iso: "PW" },
    { name: "Palestine", code: "+970", iso: "PS" },
    { name: "Panama", code: "+507", iso: "PA" },
    { name: "Papua New Guinea", code: "+675", iso: "PG" },
    { name: "Paraguay", code: "+595", iso: "PY" },
    { name: "Peru", code: "+51", iso: "PE" },
    { name: "Philippines", code: "+63", iso: "PH" },
    { name: "Poland", code: "+48", iso: "PL" },
    { name: "Portugal", code: "+351", iso: "PT" },
    { name: "Qatar", code: "+974", iso: "QA" },
    { name: "Romania", code: "+40", iso: "RO" },
    { name: "Russia", code: "+7", iso: "RU" },
    { name: "Rwanda", code: "+250", iso: "RW" },
    { name: "Saint Kitts and Nevis", code: "+1-869", iso: "KN" },
    { name: "Saint Lucia", code: "+1-758", iso: "LC" },
    { name: "Saint Vincent and the Grenadines", code: "+1-784", iso: "VC" },
    { name: "Samoa", code: "+685", iso: "WS" },
    { name: "San Marino", code: "+378", iso: "SM" },
    { name: "Sao Tome and Principe", code: "+239", iso: "ST" },
    { name: "Saudi Arabia", code: "+966", iso: "SA" },
    { name: "Senegal", code: "+221", iso: "SN" },
    { name: "Serbia", code: "+381", iso: "RS" },
    { name: "Seychelles", code: "+248", iso: "SC" },
    { name: "Sierra Leone", code: "+232", iso: "SL" },
    { name: "Singapore", code: "+65", iso: "SG" },
    { name: "Slovakia", code: "+421", iso: "SK" },
    { name: "Slovenia", code: "+386", iso: "SI" },
    { name: "Solomon Islands", code: "+677", iso: "SB" },
    { name: "Somalia", code: "+252", iso: "SO" },
    { name: "South Africa", code: "+27", iso: "ZA" },
    { name: "South Korea", code: "+82", iso: "KR" },
    { name: "South Sudan", code: "+211", iso: "SS" },
    { name: "Spain", code: "+34", iso: "ES" },
    { name: "Sri Lanka", code: "+94", iso: "LK" },
    { name: "Sudan", code: "+249", iso: "SD" },
    { name: "Suriname", code: "+597", iso: "SR" },
    { name: "Swaziland", code: "+268", iso: "SZ" },
    { name: "Sweden", code: "+46", iso: "SE" },
    { name: "Switzerland", code: "+41", iso: "CH" },
    { name: "Syria", code: "+963", iso: "SY" },
    { name: "Taiwan", code: "+886", iso: "TW" },
    { name: "Tajikistan", code: "+992", iso: "TJ" },
    { name: "Tanzania", code: "+255", iso: "TZ" },
    { name: "Thailand", code: "+66", iso: "TH" },
    { name: "Timor-Leste", code: "+670", iso: "TL" },
    { name: "Togo", code: "+228", iso: "TG" },
    { name: "Tonga", code: "+676", iso: "TO" },
    { name: "Trinidad and Tobago", code: "+1-868", iso: "TT" },
    { name: "Tunisia", code: "+216", iso: "TN" },
    { name: "Turkey", code: "+90", iso: "TR" },
    { name: "Turkmenistan", code: "+993", iso: "TM" },
    { name: "Tuvalu", code: "+688", iso: "TV" },
    { name: "Uganda", code: "+256", iso: "UG" },
    { name: "Ukraine", code: "+380", iso: "UA" },
    { name: "United Arab Emirates", code: "+971", iso: "AE" },
    { name: "United Kingdom", code: "+44", iso: "GB" },
    { name: "United States", code: "+1", iso: "US" },
    { name: "Uruguay", code: "+598", iso: "UY" },
    { name: "Uzbekistan", code: "+998", iso: "UZ" },
    { name: "Vanuatu", code: "+678", iso: "VU" },
    { name: "Vatican City", code: "+379", iso: "VA" },
    { name: "Venezuela", code: "+58", iso: "VE" },
    { name: "Vietnam", code: "+84", iso: "VN" },
    { name: "Yemen", code: "+967", iso: "YE" },
    { name: "Zambia", code: "+260", iso: "ZM" },
    { name: "Zimbabwe", code: "+263", iso: "ZW" }
  ];

  const [searchCountry, setSearchCountry] = useState("");
  const filteredCountries = countries.filter(c =>
    c.name.toLowerCase().includes(searchCountry.toLowerCase()) ||
    c.code.includes(searchCountry)
  );

  const apiBase = import.meta.env.VITE_API_BASE || "https://api.genofx.com";

  // Debounce username check
  useEffect(() => {
    // 1. If username is empty, too short, or same as original, it's not "taken" (it's either idle or original)
    if (!profileData.username || profileData.username.length < 3 || profileData.username === originalUsername) {
      setUsernameStatus('idle');
      setLastCheckedUsername("");
      return;
    }

    // 2. If we already checked this EXACT username, don't check again
    if (profileData.username === lastCheckedUsername) {
      return;
    }

    const timer = setTimeout(async () => {
      setUsernameStatus('checking');
      try {
        const res = await fetch(`${apiBase}/api/auth/check-username?username=${encodeURIComponent(profileData.username)}`);
        if (res.ok) {
          const data = await res.json();
          setUsernameStatus(data.available ? 'available' : 'taken');
          setLastCheckedUsername(profileData.username);
        } else {
          setUsernameStatus('idle');
        }
      } catch (err) {
        console.error("Username check error:", err);
        setUsernameStatus('idle');
      }
    }, 1000);

    return () => clearTimeout(timer);
  }, [profileData.username, apiBase, originalUsername, lastCheckedUsername]);

  // Debounce email check
  useEffect(() => {
    // 1. If email is invalid or same as original, skip check
    if (!profileData.email || !profileData.email.includes('@') || profileData.email === originalEmail) {
      setEmailStatus('idle');
      setLastCheckedEmail("");
      return;
    }

    // 2. If we already checked this EXACT email, don't check again
    if (profileData.email === lastCheckedEmail) {
      return;
    }

    const timer = setTimeout(async () => {
      setEmailStatus('checking');
      try {
        const res = await fetch(`${apiBase}/api/auth/check-email?email=${encodeURIComponent(profileData.email)}`);
        if (res.ok) {
          const data = await res.json();
          setEmailStatus(data.available ? 'available' : 'taken');
          setLastCheckedEmail(profileData.email);
        } else {
          setEmailStatus('idle');
        }
      } catch (err) {
        console.error("Email check error:", err);
        setEmailStatus('idle');
      }
    }, 500);

    return () => clearTimeout(timer);
  }, [profileData.email, apiBase, originalEmail, lastCheckedEmail]);

  const fetchProfile = useCallback(async () => {
    setIsLoadingProfile(true);
    try {
      const response = await authFetch("/api/profile");
      if (response.ok) {
        const data = await response.json();
        const fullPhone = data.user.phone_number || "";
        let countryCode = "+1";
        let phoneNumber = fullPhone;

        // Try to extract country code - sort by length descending to match longest code first
        const sortedCountries = [...countries].sort((a, b) => b.code.length - a.code.length);
        for (const c of sortedCountries) {
          if (fullPhone.startsWith(c.code)) {
            countryCode = c.code;
            phoneNumber = fullPhone.slice(c.code.length);
            break;
          }
        }

        const email = data.user.email || "";

        setProfileData({
          name: data.user.full_name || "",
          username: data.user.username || "",
          email: email,
          company: data.user.company || "",
          bio: data.user.bio || "",
          website: data.user.website || "",
          phone: phoneNumber,
          countryCode: countryCode
        });
        setOriginalUsername(data.user.username || "");
        setOriginalEmail(email);
        setProfilePhoto(data.user.avatar_url || null);
      }
    } catch (error) {
      if (error instanceof Error && error.message !== "Unauthorized") {
        console.error("Error fetching profile:", error);
      }
    } finally {
      setIsLoadingProfile(false);
    }
  }, [authFetch]);

  useEffect(() => {
    fetchProfile();
    window.addEventListener("GENOFX_PROFILE_UPDATED", fetchProfile);
    return () => window.removeEventListener("GENOFX_PROFILE_UPDATED", fetchProfile);
  }, [fetchProfile]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      toast.error("File size too large. Max 2MB.");
      return;
    }

    setProfileFile(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      setProfilePreview(reader.result as string);
    };
    reader.readAsDataURL(file);
    toast.success("Profile photo selected. Click 'Save Changes' to upload.");
  };

  const uploadToS3 = async (file: File, type: 'profile' | 'workspace' = 'profile') => {
    const res = await authFetch(`/api/profile/upload-url?fileType=${encodeURIComponent(file.type)}&type=${type}`);
    if (!res.ok) throw new Error("Failed to get upload URL");
    const { uploadUrl, publicUrl } = await res.json();
    const uploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      body: file,
      headers: { 'Content-Type': file.type }
    });
    if (!uploadRes.ok) throw new Error("Failed to upload to S3");
    return publicUrl;
  };

  const handleSave = async () => {
    if (!profileData.name || !profileData.username || !profileData.email) {
      toast.error("Name, Username, and Email are compulsory fields");
      return;
    }

    if (usernameStatus === 'taken') {
      toast.error("Username is already taken");
      return;
    }

    if (usernameStatus === 'checking') {
      toast.error("Please wait, checking username availability...");
      return;
    }

    if (emailStatus === 'taken') {
      toast.error("Email is already taken");
      return;
    }

    if (emailStatus === 'checking') {
      toast.error("Please wait, checking email availability...");
      return;
    }

    const usernameRegex = /^[a-zA-Z0-9_]+$/;
    if (!usernameRegex.test(profileData.username)) {
      toast.error("Username can only contain letters, numbers, and underscores");
      return;
    }

    setIsSaving(true);
    try {
      // Handle email change separately if changed
      if (profileData.email !== originalEmail) {
        setPendingNewEmail(profileData.email);
        setIsEmailChangeDialogOpen(true);
        setIsSaving(false);
        return;
      }

      let finalProfilePhoto = profilePhoto;

      if (profileFile) {
        toast.info("Uploading profile photo...");
        finalProfilePhoto = await uploadToS3(profileFile, 'profile');
      }

      const profileResponse = await authFetch("/api/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: profileData.name,
          username: profileData.username,
          email: profileData.email,
          company: profileData.company,
          bio: profileData.bio,
          website: profileData.website,
          phone_number: `${profileData.countryCode}${profileData.phone}`,
          avatar_url: finalProfilePhoto
        })
      });

      if (profileResponse.ok) {
        if (finalProfilePhoto) {
          localStorage.setItem("profile:photo", finalProfilePhoto);
        }
        setProfileFile(null);
        window.dispatchEvent(new CustomEvent("GENOFX_PROFILE_UPDATED"));
        toast.success("Profile updated successfully");
      } else {
        const error = await profileResponse.json();
        toast.error(error.message || "Failed to update profile");
      }
    } catch (error) {
      if (error instanceof Error && error.message === "Unauthorized") return;
      toast.error("An error occurred while saving");
    } finally {
      setIsSaving(false);
    }
  };

  const handleInitiateEmailChange = async () => {
    if (!emailChangePassword) {
      toast.error("Please enter your password to confirm");
      return;
    }

    if (!emailChangeConfirmed) {
      toast.error("Please confirm that you want to change your login email");
      return;
    }

    setIsInitiatingEmailChange(true);
    try {
      const response = await authFetch("/api/auth/change-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newEmail: pendingNewEmail,
          password: emailChangePassword
        })
      });

      if (response.ok) {
        toast.success("Verification code sent to your new email");
        setIsEmailChangeDialogOpen(false);
        setIsEmailVerifyDialogOpen(true);
      } else {
        const error = await response.json();
        toast.error(error.message || "Failed to initiate email change");
      }
    } catch (error) {
      if (error instanceof Error && error.message === "Unauthorized") return;
      toast.error("An error occurred");
    } finally {
      setIsInitiatingEmailChange(false);
    }
  };

  const handleVerifyEmailChange = async () => {
    if (emailChangeCode.length !== 6) {
      toast.error("Please enter the 6-digit code");
      return;
    }

    setIsVerifyingEmailChange(true);
    try {
      const response = await authFetch("/api/auth/verify-email-change", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newEmail: pendingNewEmail,
          code: emailChangeCode
        })
      });

      if (response.ok) {
        toast.success("Email updated successfully");
        setOriginalEmail(pendingNewEmail);
        setIsEmailVerifyDialogOpen(false);
        setEmailChangeCode("");
        setEmailChangePassword("");
        setEmailChangeConfirmed(false);
        // Trigger profile refresh
        window.dispatchEvent(new CustomEvent("GENOFX_PROFILE_UPDATED"));

        // After email change, we should probably save the rest of the profile if there were other changes
        // For simplicity, we just refresh everything
        fetchProfile();
      } else {
        const error = await response.json();
        toast.error(error.message || "Invalid verification code");
      }
    } catch (error) {
      if (error instanceof Error && error.message === "Unauthorized") return;
      toast.error("An error occurred during verification");
    } finally {
      setIsVerifyingEmailChange(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!deletePassword) {
      toast.error("Please enter your password to confirm deletion");
      return;
    }

    if (deleteConfirmationText.trim().toUpperCase() !== 'DELETE') {
      toast.error("Type DELETE to confirm account deletion");
      return;
    }

    setIsDeleting(true);
    try {
      const response = await authFetch("/api/auth/delete-account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: deletePassword, confirmationText: deleteConfirmationText })
      });

      const data = await response.json();

      if (response.ok) {
        const keysToRemove = [
          "genofx:token",
          "genofx:refreshToken",
          "genofx:username",
          "genofx:user",
          "genofx:email",
          "profile:name",
          "profile:username",
          "profile:photo"
        ];
        keysToRemove.forEach(key => localStorage.removeItem(key));
        toast.success("Account deleted successfully");
        setDeleteConfirmationText("");
        navigate("/auth/login");
      } else {
        toast.error(data.message || "Failed to delete account");
      }
    } catch (error) {
      if (error instanceof Error && error.message === "Unauthorized") return;
      console.error("Delete account error:", error);
      toast.error("An error occurred while deleting your account");
    } finally {
      setIsDeleting(false);
    }
  };

  if (isLoadingProfile) {
    return (
      <div className="flex h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-w-0 max-w-4xl mx-auto pb-8">
      {/* Premium Header / Banner Area - Compact */}
      <div className="relative mb-6 rounded-[24px] overflow-hidden bg-gradient-to-br from-primary/10 via-background to-background border border-border/40 p-6 md:p-8">
        <div className="absolute top-0 right-0 w-64 h-64 bg-primary/5 rounded-full blur-[80px] -mr-32 -mt-32" />
        <div className="absolute bottom-0 left-0 w-48 h-48 bg-blue-500/5 rounded-full blur-[60px] -ml-24 -mb-24" />

        <div className="relative flex flex-col md:flex-row items-center gap-6 md:gap-8">
          {/* Avatar Area - Compact */}
          <div className="relative group">
            <div
              className="h-24 w-24 md:h-28 md:w-28 rounded-[30px] overflow-hidden border-4 border-background bg-muted shadow-xl shadow-primary/10 flex items-center justify-center transition-all duration-500 group-hover:scale-[1.02] cursor-pointer"
              onClick={() => {
                window.open('https://gravatar.com', '_blank');
              }}
              title="Change avatar on Gravatar"
            >
              {profilePhoto ? (
                <img 
                  src={profilePhoto}
                  alt="Profile"
                  className="h-full w-full object-cover"
                />
              ) : (
                <HugeiconsIcon icon={User} className="h-10 w-10 md:h-12 md:w-12 text-muted-foreground/40"  />
              )}
              {/* Hover overlay */}
              <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 group-hover:opacity-100 rounded-[30px] transition-all">
                <span className="text-[10px] font-semibold">Gravatar</span>
              </div>
            </div>
            <div className="mt-2 text-center">
              <a 
                href="https://gravatar.com" 
                target="_blank" 
                rel="noopener noreferrer"
                className="text-[10px] text-primary hover:underline"
              >
                Change avatar on Gravatar â†’
              </a>
              <p className="text-[9px] text-muted-foreground mt-0.5">
                Gravatar links your avatar to your email globally
              </p>
            </div>
          </div>

          <div className="text-center md:text-left space-y-2 flex-1 min-w-0">
            <div className="space-y-0.5">
              <h1 className="text-2xl md:text-3xl font-extrabold  text-foreground truncate">
                {profileData.name || "Set your name"}
              </h1>
              <p className="flex items-center justify-center md:justify-start gap-2 text-xs text-muted-foreground font-medium truncate">
                <span className="text-primary font-semibold">@{originalUsername || profileData.username || "username"}</span>
                <span className="h-1 w-1 rounded-full bg-border" />
                <span className="truncate">{originalEmail || profileData.email}</span>
              </p>
            </div>

          </div>

          <div className="flex items-center gap-2">
            <Button
              size="lg"
              onClick={handleSave}
              disabled={isSaving}
              className="h-10 px-6 rounded-[14px] bg-primary text-primary-foreground font-semibold shadow-lg shadow-primary/20 hover:shadow-primary/30 transition-all active:scale-95 text-xs"
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-2" /> : <HugeiconsIcon icon={Check} className="h-3.5 w-3.5 mr-2"  />}
              {isSaving ? "Saving..." : "Save Profile"}
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-6">
        {/* Main Info Column */}
        <div className="space-y-6">
          <Card className="border-border/40 bg-background/50 overflow-hidden rounded-[24px] shadow-sm">
            <CardHeader className="pb-3 border-b border-border/40 bg-muted/5 py-4">
              <CardTitle className="text-[10px] font-semibold text-muted-foreground flex items-center gap-2">
                <HugeiconsIcon icon={User} className="h-3.5 w-3.5"  />
                Personal Information
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6 space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <Label className="text-[10px] font-semibold text-muted-foreground  ml-1">Full Name</Label>
                  <Input
                    value={profileData.name}
                    onChange={(e) => setProfileData({ ...profileData, name: e.target.value })}
                    placeholder="John Doe"
                    maxLength={50}
                    disabled={isLoadingProfile || isSaving}
                    className="h-10 text-xs rounded-[12px] border-border/60 focus:ring-primary/10 bg-background"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[10px] font-semibold text-muted-foreground  ml-1">Username</Label>
                  <div className="relative">
                    <Input
                      value={profileData.username}
                      onChange={(e) => setProfileData({ ...profileData, username: e.target.value })}
                      placeholder="johndoe"
                      maxLength={30}
                      disabled={isLoadingProfile || isSaving}
                      className={`h-10 text-xs rounded-[12px] border-border/60 focus:ring-primary/10 bg-background pr-10 ${usernameStatus === 'taken' ? 'border-red-500' : usernameStatus === 'available' ? 'border-green-500' : ''
                        }`}
                    />
                    <div className="absolute right-3 top-1/2 -translate-y-1/2">
                      {usernameStatus === 'checking' && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                      {usernameStatus === 'available' && <HugeiconsIcon icon={Check} className="h-3.5 w-3.5 text-green-500"  />}
                      {usernameStatus === 'taken' && <HugeiconsIcon icon={X} className="h-3.5 w-3.5 text-red-500"  />}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label className="text-[10px] font-semibold text-muted-foreground  ml-1">Email Address</Label>
                <div className="relative">
                  <Input
                    value={profileData.email}
                    onChange={(e) => setProfileData({ ...profileData, email: e.target.value })}
                    placeholder="john@example.com"
                    type="email"
                    maxLength={100}
                    disabled={isLoadingProfile || isSaving}
                    className={`h-10 text-xs rounded-[12px] border-border/60 focus:ring-primary/10 bg-muted/20 font-medium ${emailStatus === 'taken' ? 'border-red-500' : emailStatus === 'available' ? 'border-green-500' : ''
                      }`}
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2">
                    {emailStatus === 'checking' && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                    {emailStatus === 'available' && <HugeiconsIcon icon={Check} className="h-3.5 w-3.5 text-green-500"  />}
                    {emailStatus === 'taken' && <HugeiconsIcon icon={X} className="h-3.5 w-3.5 text-red-500"  />}
                  </div>
                </div>
                {emailStatus === 'available' && profileData.email !== originalEmail && (
                  <p className="text-[10px] text-blue-500 mt-1.5 font-medium ml-1">Note: Email changes require verification</p>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <Label className="text-[10px] font-semibold text-muted-foreground  ml-1">Company</Label>
                  <Input
                    value={profileData.company}
                    onChange={(e) => setProfileData({ ...profileData, company: e.target.value })}
                    placeholder="Your Organization"
                    maxLength={50}
                    disabled={isLoadingProfile || isSaving}
                    className="h-10 text-xs rounded-[12px] border-border/60"
                  />
                </div>
                <div className="space-y-1.5 flex flex-col">
                  <Label className="text-[10px] font-semibold text-muted-foreground  ml-1 mb-1.5">Phone Number</Label>
                  <div className="flex gap-2">
                    <Select
                      value={profileData.countryCode}
                      onValueChange={(val) => setProfileData({ ...profileData, countryCode: val })}
                    >
                      <SelectTrigger className="w-[80px] md:w-[100px] h-10 text-xs rounded-[12px] border-border/60 bg-background flex-shrink-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="rounded-[16px] border-border/40 z-[9999] bg-popover max-h-[300px]">
                        <div className="px-2 pb-2 pt-1 border-b border-border/40 mb-1">
                          <Input
                            placeholder="Find country..."
                            className="h-8 text-[10px] rounded-[8px] border-none bg-muted/30 focus:ring-0"
                            value={searchCountry}
                            onChange={(e) => setSearchCountry(e.target.value)}
                            onKeyDown={(e) => e.stopPropagation()}
                          />
                        </div>
                        <ScrollArea className="h-[200px]">
                          {filteredCountries.map((c) => (
                            <SelectItem key={`${c.iso}-${c.code}`} value={c.code} className="text-[11px] py-2 rounded-[8px] my-0.5 mx-1">
                              <span className="flex items-center gap-2">
                                <span className="font-semibold text-primary min-w-[24px]">{c.code}</span>
                                <span className="text-muted-foreground truncate max-w-[120px]">{c.name}</span>
                              </span>
                            </SelectItem>
                          ))}
                        </ScrollArea>
                      </SelectContent>
                    </Select>
                    <Input
                      value={profileData.phone}
                      onChange={(e) => setProfileData({ ...profileData, phone: e.target.value })}
                      placeholder="Phone"
                      className="flex-1 h-10 text-xs rounded-[12px] border-border/60 min-w-0"
                    />
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-border/40 bg-background/50 overflow-hidden rounded-[24px] shadow-sm">
            <CardHeader className="pb-3 border-b border-border/40 bg-muted/5 py-4">
              <CardTitle className="text-[10px] font-semibold text-muted-foreground flex items-center gap-2">
                <HugeiconsIcon icon={Globe} className="h-3.5 w-3.5"  />
                Presence
              </CardTitle>
            </CardHeader>
            <CardContent className="pt-6 space-y-5">
              <div className="space-y-1.5">
                <Label className="text-[10px] font-semibold text-muted-foreground  ml-1">Bio</Label>
                <Textarea
                  value={profileData.bio}
                  onChange={(e) => setProfileData({ ...profileData, bio: e.target.value })}
                  placeholder="Share a bit about yourself..."
                  className="min-h-[100px] text-xs rounded-[16px] border-border/60 focus:ring-primary/10 bg-background resize-none leading-relaxed"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[10px] font-semibold text-muted-foreground  ml-1">Website</Label>
                <div className="relative">
                  <HugeiconsIcon icon={Globe} className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/50"  />
                  <Input
                    value={profileData.website}
                    onChange={(e) => setProfileData({ ...profileData, website: e.target.value })}
                    placeholder="https://yourwebsite.com"
                    className="pl-10 h-10 text-xs rounded-[12px] border-border/60"
                  />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar Column */}
        <div className="space-y-6">
          <Card className="border-red-500/20 bg-red-500/[0.01] overflow-hidden rounded-[24px]">
          <CardHeader className="pb-3 border-b border-red-500/10 bg-red-500/[0.03] py-4">
            <CardTitle className="text-[10px] font-semibold text-red-500 flex items-center gap-2">
              <HugeiconsIcon icon={AlertTriangle} className="h-3.5 w-3.5"  />
              Danger Zone
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-5 space-y-4 text-center md:text-left">
            <div className="p-4 rounded-[16px] bg-background border border-red-500/10 space-y-3">
              <div className="space-y-0.5">
                <h4 className="text-xs font-semibold text-foreground">Delete Account</h4>
                <p className="text-[10px] text-muted-foreground leading-relaxed">
                  Permanently remove your account and all associated data. This cannot be undone.
                </p>
              </div>

              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive" className="w-full h-9 rounded-[10px] bg-red-500 hover:bg-red-600 font-semibold text-[10px] shadow-lg shadow-red-500/10 transition-all">
                    Delete My Account
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent className="rounded-[24px] p-6 border-red-500/20 z-[9999] bg-background max-w-[360px]">
                  <AlertDialogHeader className="space-y-3">
                    <div className="h-12 w-12 rounded-[18px] bg-red-500/10 flex items-center justify-center mx-auto mb-1">
                      <HugeiconsIcon icon={AlertTriangle} className="h-6 w-6 text-red-500"  />
                    </div>
                    <AlertDialogTitle className="text-xl font-extrabold text-center">Are you absolutely sure?</AlertDialogTitle>
                    <AlertDialogDescription className="text-center text-xs leading-relaxed px-2">
                      This action is permanent. All your workspaces, projects, and personal data will be wiped from our servers forever.
                    </AlertDialogDescription>
                  </AlertDialogHeader>

                  <div className="my-5 space-y-2">
                    <Label className="text-[10px] font-semibold text-foreground ml-1 ">Enter password to confirm</Label>
                    <Input
                      type="password"
                      placeholder="â€¢â€¢â€¢â€¢â€¢â€¢â€¢â€¢"
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      className="h-10 rounded-[12px] border-border/60 text-center text-base "
                    />
                    <Label className="text-[10px] font-semibold text-foreground ml-1 ">Type DELETE to proceed</Label>
                    <Input
                      type="text"
                      placeholder="DELETE"
                      value={deleteConfirmationText}
                      onChange={(e) => setDeleteConfirmationText(e.target.value)}
                      className="h-10 rounded-[12px] border-border/60 text-center text-sm font-semibold "
                    />
                  </div>

                  <AlertDialogFooter className="sm:flex-col gap-2">
                    <AlertDialogAction
                      onClick={handleDeleteAccount}
                      className="w-full h-10 bg-red-500 hover:bg-red-600 text-white rounded-[12px] font-semibold py-0 text-xs"
                      disabled={isDeleting || !deletePassword || deleteConfirmationText.trim().toUpperCase() !== 'DELETE'}
                    >
                      {isDeleting ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-2" /> : null}
                      Delete Everything Permanently
                    </AlertDialogAction>
                    <AlertDialogCancel className="w-full h-10 rounded-[12px] border-border/60 font-semibold m-0 text-xs">
                      Nevermind, keep my account
                    </AlertDialogCancel>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          </CardContent>
        </Card>

        <Card className="border-border/40 bg-muted/5 rounded-[28px] p-6">
          <div className="space-y-4 text-center">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center mx-auto">
              <HugeiconsIcon icon={Shield} className="h-6 w-6 text-primary"  />
            </div>
            <div className="space-y-1">
              <h4 className="text-sm font-semibold">Privacy & Security</h4>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                Your data is encrypted and stored securely. We never sell your personal information.
              </p>
            </div>
          </div>
        </Card>
      </div>

      </div>

      {/* Email Change Password Dialog */}
      <AlertDialog open={isEmailChangeDialogOpen} onOpenChange={setIsEmailChangeDialogOpen}>
        <AlertDialogContent className="rounded-[24px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Email Change</AlertDialogTitle>
            <AlertDialogDescription className="space-y-3">
              <p>Changing your email to <strong>{pendingNewEmail}</strong> requires password confirmation. A verification code will be sent to the new email address.</p>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Password</Label>
                <Input
                  type="password"
                  placeholder="Enter your password"
                  value={emailChangePassword}
                  onChange={(e) => setEmailChangePassword(e.target.value)}
                  className="rounded-[10px] border-border/60"
                />
              </div>
              <label className="flex items-start gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={emailChangeConfirmed}
                  onChange={(e) => setEmailChangeConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                I understand this changes my login email and requires verification on the new email.
              </label>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setIsEmailChangeDialogOpen(false)}>Cancel</AlertDialogCancel>
            <Button
              onClick={handleInitiateEmailChange}
              disabled={isInitiatingEmailChange || !emailChangePassword || !emailChangeConfirmed}
              className="rounded-[12px]"
            >
              {isInitiatingEmailChange ? "Sending code..." : "Confirm & Send Code"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Email Verification Dialog */}
      <AlertDialog open={isEmailVerifyDialogOpen} onOpenChange={setIsEmailVerifyDialogOpen}>
        <AlertDialogContent className="rounded-[24px]">
          <AlertDialogHeader>
            <AlertDialogTitle>Verify New Email</AlertDialogTitle>
            <AlertDialogDescription className="space-y-3 text-center">
              <p>Please enter the 6-digit verification code sent to <strong>{pendingNewEmail}</strong>.</p>
              <div className="flex justify-center py-4">
                <InputOTP
                  maxLength={6}
                  value={emailChangeCode}
                  onChange={setEmailChangeCode}
                >
                  <InputOTPGroup className="gap-2">
                    <InputOTPSlot index={0} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={1} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={2} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={3} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={4} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={5} className="rounded-lg border-border/60" />
                  </InputOTPGroup>
                </InputOTP>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setIsEmailVerifyDialogOpen(false)}>Cancel</AlertDialogCancel>
            <Button
              onClick={handleVerifyEmailChange}
              disabled={isVerifyingEmailChange || emailChangeCode.length !== 6}
              className="rounded-[12px]"
            >
              {isVerifyingEmailChange ? "Verifying..." : "Verify & Update"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div >
  );
}

function WorkspaceGeneralSettings({
  currentWorkspaceId,
  workspaces,
  onUpdate,
  onDelete
}: {
  currentWorkspaceId: string;
  workspaces: Workspace[];
  onUpdate: () => void;
  onDelete: (id: string) => void;
}) {
  const authFetch = useAuthFetch();
  const [isSaving, setIsSaving] = useState(false);
  const [workspaceAvatar, setWorkspaceAvatar] = useState<string | null>(null);
  const [workspacePreview, setWorkspacePreview] = useState<string | null>(null);
  const [workspaceFile, setWorkspaceFile] = useState<File | null>(null);
  const [workspaceData, setWorkspaceData] = useState({
    name: "",
    description: ""
  });
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const activeWorkspace = workspaces.find(w => String(w.id) === String(currentWorkspaceId));
    if (activeWorkspace) {
      setWorkspaceData({
        name: activeWorkspace.name || "",
        description: activeWorkspace.description || ""
      });
      setWorkspaceAvatar(activeWorkspace.avatar_url || null);
      setIsLoading(false);
    }
  }, [currentWorkspaceId, workspaces]);

  const handleWorkspaceAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error("File size too large. Max 2MB.");
      return;
    }
    setWorkspaceFile(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      setWorkspacePreview(reader.result as string);
    };
    reader.readAsDataURL(file);
    toast.success("Workspace avatar selected. Click 'Save Changes' to upload.");
  };

  const removeWorkspaceAvatar = () => {
    setWorkspaceFile(null);
    setWorkspacePreview(null);
    setWorkspaceAvatar(null);
    toast.success("Workspace avatar removed. Click 'Save Changes' to apply.");
  };

  const uploadToS3 = async (file: File) => {
    const res = await authFetch(`/api/profile/upload-url?fileType=${encodeURIComponent(file.type)}&type=workspace`);
    if (!res.ok) throw new Error("Failed to get upload URL");
    const { uploadUrl, publicUrl } = await res.json();
    const uploadRes = await fetch(uploadUrl, {
      method: 'PUT',
      body: file,
      headers: { 'Content-Type': file.type }
    });
    if (!uploadRes.ok) throw new Error("Failed to upload to S3");
    return publicUrl;
  };

  const handleSave = async () => {
    if (!workspaceData.name) {
      toast.error("Workspace name is required");
      return;
    }

    setIsSaving(true);
    try {
      let finalWorkspaceAvatar = workspaceAvatar;
      if (workspaceFile) {
        toast.info("Uploading workspace avatar...");
        finalWorkspaceAvatar = await uploadToS3(workspaceFile);
      }

      const response = await authFetch(`/api/workspaces/${currentWorkspaceId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: workspaceData.name,
          description: workspaceData.description,
          avatar_url: finalWorkspaceAvatar
        })
      });

      if (response.ok) {
        toast.success("Workspace settings updated");
        setWorkspaceFile(null);
        onUpdate();
      } else {
        const error = await response.json();
        toast.error(error.message || "Failed to update workspace settings");
      }
    } catch (error) {
      toast.error("An error occurred while saving");
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-4 flex flex-col flex-shrink min-w-0">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold mb-1">Workspace Settings</h3>
          <p className="text-xs text-muted-foreground">Manage your workspace name, description, and branding</p>
        </div>
        <Button size="sm" onClick={handleSave} className="h-8 text-xs px-6 rounded-[10px] bg-primary hover:bg-primary/90" disabled={isSaving}>
          {isSaving ? "Saving..." : "Save Changes"}
        </Button>
      </div>

      <Card className="border-border/40 bg-background/50  overflow-hidden">
        <CardHeader className="pb-4 border-b border-border/40">
          <div className="flex items-center gap-4">
            <div className="relative group">
              <div className="h-20 w-20 rounded-[24px] overflow-hidden border-2 border-border/50 bg-muted flex items-center justify-center transition-all group-hover:border-primary/50">
                {(workspacePreview || workspaceAvatar) ? (
                  <img src={workspacePreview || (workspaceAvatar as string)} alt="Workspace" className="h-full w-full object-cover" />
                ) : (
                  <HugeiconsIcon icon={Monitor} className="h-8 w-8 text-muted-foreground"  />
                )}
              </div>
              <label className="absolute inset-0 flex items-center justify-center bg-black/40 text-white opacity-0 group-hover:opacity-100 cursor-pointer rounded-[24px] transition-all">
                <Input type="file" accept="image/*" className="hidden" onChange={handleWorkspaceAvatarUpload} />
                <span className="text-xs font-semibold">Change</span>
              </label>
            </div>
            <div className="space-y-1.5">
              <CardTitle className="text-sm font-semibold">Workspace Icon</CardTitle>
              <CardDescription className="text-[11px] max-w-[200px]">Update your workspace avatar for better identification.</CardDescription>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" className="h-7 text-[10px] rounded-[8px]" onClick={() => {
                  const input = document.createElement('input');
                  input.type = 'file';
                  input.accept = 'image/*';
                  input.onchange = (e: any) => handleWorkspaceAvatarUpload(e);
                  input.click();
                }}>Change Icon</Button>
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-6 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold text-muted-foreground">WORKSPACE NAME <span className="text-red-500">*</span></Label>
            <Input
              value={workspaceData.name}
              onChange={(e) => setWorkspaceData({ ...workspaceData, name: e.target.value })}
              placeholder="My Awesome Workspace"
              maxLength={50}
              className="h-9 text-xs rounded-[12px] border-border/60 focus:ring-primary/20"
            />
          </div>

          <div className="space-y-1.5">
            <Label className="text-[11px] font-semibold text-muted-foreground">DESCRIPTION</Label>
            <Textarea
              value={workspaceData.description}
              onChange={(e) => setWorkspaceData({ ...workspaceData, description: e.target.value })}
              placeholder="Tell us what this workspace is about..."
              className="min-h-[100px] text-xs rounded-[12px] border-border/60 focus:ring-primary/20 resize-none"
            />
          </div>
        </CardContent>
      </Card>

      <Card className="border-red-500/20 bg-red-500/[0.02] dark:bg-red-500/[0.05]">
        <CardHeader className="pb-3">
          <CardTitle className="text-xs font-semibold flex items-center gap-2 text-red-500">
            <HugeiconsIcon icon={AlertTriangle} className="h-3.5 w-3.5"  />
            Danger Zone
          </CardTitle>
          <CardDescription className="text-[11px]">Actions that cannot be undone. Use with caution.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between gap-4 p-3 rounded-[12px] bg-red-500/[0.03] border border-red-500/10">
            <div className="space-y-0.5">
              <Label className="text-xs font-semibold text-red-600 dark:text-red-400">Delete Workspace</Label>
              <p className="text-[10px] text-muted-foreground">Permanently remove this workspace and all its data.</p>
            </div>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="destructive" size="sm" className="h-8 text-[11px] rounded-[10px] bg-red-500 hover:bg-red-600">
                  Delete Workspace
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent className="rounded-[24px] border-red-500/20">
                <AlertDialogHeader>
                  <AlertDialogTitle className="text-red-500 flex items-center gap-2">
                    <HugeiconsIcon icon={AlertTriangle} className="h-5 w-5"  />
                    Are you absolutely sure?
                  </AlertDialogTitle>
                  <AlertDialogDescription className="text-sm">
                    This action is irreversible. All data associated with this workspace will be permanently deleted.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="gap-2">
                  <AlertDialogCancel className="rounded-[12px] border-border/60">Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    onClick={() => onDelete(currentWorkspaceId)}
                    className="bg-red-500 hover:bg-red-600 text-white rounded-[12px]"
                  >
                    Delete Workspace
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function SecuritySettings() {
  const authFetch = useAuthFetch();
  const [user, setUser] = useState<any>(null);
  const [passwords, setPasswords] = useState({
    current: "",
    new: "",
    confirm: ""
  });
  const [isUpdating, setIsUpdating] = useState(false);

  // 2FA State
  const [is2FAEnabled, setIs2FAEnabled] = useState(false);
  const [is2FADialogOpen, setIs2FADialogOpen] = useState(false);
  const [setupStep, setSetupStep] = useState<'password' | 'method' | 'totp' | 'verify'>('password');
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mfaSecret, setMfaSecret] = useState("");
  const [mfaCode, setMfaCode] = useState("");
  const [isSettingUp, setIsSettingUp] = useState(false);
  const [backupCodesRemaining, setBackupCodesRemaining] = useState(0);
  const [backupCodesDialogOpen, setBackupCodesDialogOpen] = useState(false);
  const [latestBackupCodes, setLatestBackupCodes] = useState<string[]>([]);
  const [isBackupOpLoading, setIsBackupOpLoading] = useState(false);
  const [backupConfirmPassword, setBackupConfirmPassword] = useState("");
  const [backupConfirmCode, setBackupConfirmCode] = useState("");
  const [disableDialogOpen, setDisableDialogOpen] = useState(false);
  const [disableConfirmPassword, setDisableConfirmPassword] = useState("");
  const [disableConfirmCode, setDisableConfirmCode] = useState("");
  const [isDisabling2FA, setIsDisabling2FA] = useState(false);

  // Sessions State
  const [isLoadingSecurity, setIsLoadingSecurity] = useState(true);

  const fetchSecurityStatus = useCallback(async () => {
    setIsLoadingSecurity(true);
    try {
      // Fetch profile for 2FA status and user info
      const profileRes = await authFetch("/api/profile");
      if (profileRes.ok) {
        const profileData = await profileRes.json();
        setUser(profileData.user);
        const enabled = profileData.user.mfa_enabled || false;
        setIs2FAEnabled(enabled);

        if (enabled) {
          const backupRes = await authFetch("/api/auth/2fa/backup-codes");
          if (backupRes.ok) {
            const backupData = await backupRes.json();
            setBackupCodesRemaining(Number(backupData.backupCodesRemaining || 0));
          }
        } else {
          setBackupCodesRemaining(0);
        }
      }
    } catch (error) {
      console.error("Error fetching security status:", error);
    } finally {
      setIsLoadingSecurity(false);
    }
  }, [authFetch]);

  useEffect(() => {
    fetchSecurityStatus();
  }, [fetchSecurityStatus]);

  const start2FASetup = () => {
    setSetupStep('password');
    setConfirmPassword("");
    setMfaSecret("");
    setMfaCode("");
    setIs2FADialogOpen(true);
  };

  const handlePasswordConfirm = async () => {
    if (!confirmPassword) {
      toast.error("Please enter your password");
      return;
    }
    setIsSettingUp(true);
    try {
      // For now, we only support TOTP (authenticator app) as it's the most common for software tokens
      // If we wanted email MFA, we'd need to handle that separately via dedicated email-MFA backend flow
      const response = await authFetch("/api/auth/2fa/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: confirmPassword })
      });
      const data = await response.json();
      if (response.ok) {
        setMfaSecret(data.secretCode);
        setSetupStep('method'); // Go to method selection
      } else {
        toast.error(data.message || "Failed to initiate 2FA setup");
      }
    } catch (error) {
      toast.error("An error occurred");
    } finally {
      setIsSettingUp(false);
    }
  };

  const handleVerify2FA = async () => {
    if (mfaCode.length !== 6) {
      toast.error("Please enter the 6-digit code");
      return;
    }
    setIsSettingUp(true);
    try {
      const response = await authFetch("/api/auth/2fa/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: mfaCode, deviceName: "Web Browser" })
      });
      if (response.ok) {
        setIs2FAEnabled(true);
        const data = await response.json();
        const codes = Array.isArray(data.backupCodes) ? data.backupCodes : [];
        setLatestBackupCodes(codes);
        setBackupCodesRemaining(codes.length);
        if (codes.length > 0) {
          setBackupCodesDialogOpen(true);
        }
        setIs2FADialogOpen(false);
        toast.success("2FA enabled successfully");
      } else {
        const data = await response.json();
        toast.error(data.message || "Invalid verification code");
      }
    } catch (error) {
      toast.error("Failed to verify code");
    } finally {
      setIsSettingUp(false);
    }
  };

  const disable2FA = async () => {
    if (!disableConfirmPassword && !disableConfirmCode) {
      toast.error("Enter current password or a 2FA/backup code");
      return;
    }

    setIsDisabling2FA(true);
    try {
      const response = await authFetch("/api/auth/2fa/disable", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: disableConfirmPassword || undefined,
          code: disableConfirmCode || undefined,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setIs2FAEnabled(false);
        setBackupCodesRemaining(0);
        setDisableDialogOpen(false);
        setDisableConfirmPassword("");
        setDisableConfirmCode("");
        toast.success("2FA disabled");
      } else {
        toast.error(data.message || "Failed to disable 2FA");
      }
    } catch (error) {
      toast.error("Failed to disable 2FA");
    } finally {
      setIsDisabling2FA(false);
    }
  };

  const regenerateBackupCodes = async () => {
    if (!backupConfirmPassword && !backupConfirmCode) {
      toast.error("Enter current password or a 2FA/backup code");
      return;
    }

    setIsBackupOpLoading(true);
    try {
      const response = await authFetch("/api/auth/2fa/backup-codes/regenerate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          password: backupConfirmPassword || undefined,
          code: backupConfirmCode || undefined,
        }),
      });
      const data = await response.json().catch(() => ({}));

      if (response.ok) {
        const codes = Array.isArray(data.backupCodes) ? data.backupCodes : [];
        setLatestBackupCodes(codes);
        setBackupCodesRemaining(codes.length);
        setBackupCodesDialogOpen(true);
        setBackupConfirmPassword("");
        setBackupConfirmCode("");
        toast.success("Backup codes regenerated");
      } else {
        toast.error(data.message || "Failed to regenerate backup codes");
      }
    } catch (error) {
      toast.error("Failed to regenerate backup codes");
    } finally {
      setIsBackupOpLoading(false);
    }
  };

  const copyBackupCodes = async () => {
    if (!latestBackupCodes.length) return;
    try {
      await navigator.clipboard.writeText(latestBackupCodes.join('\n'));
      toast.success("Backup codes copied");
    } catch (_error) {
      toast.error("Failed to copy backup codes");
    }
  };

  const handleUpdatePassword = async () => {
    if (!passwords.current || !passwords.new) {
      toast.error("Please fill in all password fields");
      return;
    }
    if (passwords.new !== passwords.confirm) {
      toast.error("New passwords do not match");
      return;
    }

    // Password validation rules
    const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
    if (!passwordRegex.test(passwords.new)) {
      toast.error("Password must be at least 8 characters long and include uppercase, lowercase, number, and special character.");
      return;
    }

    if (passwords.new === passwords.current) {
      toast.error("New password cannot be the same as the old password");
      return;
    }

    setIsUpdating(true);
    try {
      const response = await authFetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          oldPassword: passwords.current,
          newPassword: passwords.new
        })
      });

      const data = await response.json();
      if (response.ok) {
        toast.success("Password updated successfully");
        setPasswords({ current: "", new: "", confirm: "" });
      } else {
        // Handle common authentication errors
        if (data.message?.includes('LimitExceededException')) {
          toast.error("Too many attempts. Please try again later.");
        } else if (data.message?.includes('NotAuthorizedException')) {
          toast.error("Incorrect current password");
        } else {
          toast.error(data.message || "Failed to update password");
        }
      }
    } catch (error) {
      if (error instanceof Error && error.message === "Unauthorized") return;
      toast.error("An error occurred. Please check your connection.");
    } finally {
      setIsUpdating(false);
    }
  };

  if (isLoadingSecurity) {
    return (
      <div className="flex h-[400px] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="space-y-3 flex flex-col flex-shrink min-w-0">
      <div>
        <h3 className="text-sm font-semibold mb-1">Security</h3>
        <p className="text-xs text-muted-foreground">Manage your account security and authentication</p>
      </div>

      {/* Password Section - Different UI for social users without password */}
      {user?.is_social && !user?.has_password ? (
        <Card className="border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs flex items-center gap-2">
              <HugeiconsIcon icon={Key} className="h-3 w-3"  />
              Add Password
            </CardTitle>
            <CardDescription className="text-xs">
              You signed up with Google. Add a password to also log in with email.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 flex flex-col flex-shrink min-w-0">
            <div className="space-y-1">
              <Label className="text-xs">New Password</Label>
              <Input
                type="password"
                className="h-7 text-xs"
                value={passwords.new}
                onChange={(e) => setPasswords({ ...passwords, new: e.target.value })}
                placeholder="At least 8 characters"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Confirm Password</Label>
              <Input
                type="password"
                className="h-7 text-xs"
                value={passwords.confirm}
                onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })}
                placeholder="Re-enter password"
              />
            </div>
            <p className="text-[10px] text-muted-foreground">
              Password must be at least 8 characters with uppercase, lowercase, number, and special character.
            </p>
            <Button
              size="sm"
              className="h-6 text-xs mt-2"
              onClick={async () => {
                if (!passwords.new) {
                  toast.error("Please enter a password");
                  return;
                }
                if (passwords.new !== passwords.confirm) {
                  toast.error("Passwords do not match");
                  return;
                }
                const passwordRegex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
                if (!passwordRegex.test(passwords.new)) {
                  toast.error("Password must meet the requirements");
                  return;
                }
                setIsUpdating(true);
                try {
                  const response = await authFetch("/api/auth/set-password", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ password: passwords.new })
                  });
                  const data = await response.json();
                  if (response.ok) {
                    toast.success("Password added successfully! You can now log in with email too.");
                    setPasswords({ current: "", new: "", confirm: "" });
                    fetchSecurityStatus(); // Refresh to update UI
                  } else {
                    toast.error(data.message || "Failed to set password");
                  }
                } catch (error) {
                  toast.error("An error occurred");
                } finally {
                  setIsUpdating(false);
                }
              }}
              disabled={isUpdating}
            >
              {isUpdating ? "Adding..." : "Add Password"}
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="border-border/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs flex items-center gap-2">
              <HugeiconsIcon icon={Key} className="h-3 w-3"  />
              Change Password
            </CardTitle>
            <CardDescription className="text-xs">Update your account password</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 flex flex-col flex-shrink min-w-0">
            <div className="space-y-1">
              <Label className="text-xs">Current Password</Label>
              <Input
                type="password"
                className="h-7 text-xs"
                value={passwords.current}
                onChange={(e) => setPasswords({ ...passwords, current: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">New Password</Label>
              <Input
                type="password"
                className="h-7 text-xs"
                value={passwords.new}
                onChange={(e) => setPasswords({ ...passwords, new: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Confirm New Password</Label>
              <Input
                type="password"
                className="h-7 text-xs"
                value={passwords.confirm}
                onChange={(e) => setPasswords({ ...passwords, confirm: e.target.value })}
              />
            </div>
            <Button
              size="sm"
              className="h-6 text-xs mt-2"
              onClick={handleUpdatePassword}
              disabled={isUpdating}
            >
              {isUpdating ? "Updating..." : "Update Password"}
            </Button>
          </CardContent>
        </Card>
      )}

      <Card className="border-border/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs flex items-center gap-2">
            <HugeiconsIcon icon={Shield} className="h-3 w-3"  />
            Two-Factor Authentication
          </CardTitle>
          <CardDescription className="text-xs">Add an extra layer of security</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 flex flex-col flex-shrink min-w-0">
          <div className="flex items-center justify-between flex-wrap flex-shrink min-w-0">
            <div className="space-y-0.5">
              <Label className="text-xs">Enable 2FA</Label>
              <p className="text-xs text-muted-foreground">Protect your account with 2FA</p>
            </div>
            <Switch
              checked={is2FAEnabled}
              onCheckedChange={(checked) => {
                if (checked) start2FASetup();
                else setDisableDialogOpen(true);
              }}
            />
          </div>
          {is2FAEnabled ? (
            <div className="space-y-2">
              <p className="text-[10px] text-green-500 font-medium flex items-center gap-1">
                <HugeiconsIcon icon={Shield} className="h-2.5 w-2.5"  /> 2FA is active on your account.
              </p>
              <p className="text-[10px] text-muted-foreground">Backup codes remaining: {backupCodesRemaining}</p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 text-xs"
                  onClick={() => setBackupCodesDialogOpen(true)}
                  disabled={!latestBackupCodes.length}
                >
                  View Latest Codes
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-6 text-xs"
                  onClick={regenerateBackupCodes}
                  disabled={isBackupOpLoading}
                >
                  {isBackupOpLoading ? "Regenerating..." : "Regenerate Codes"}
                </Button>
              </div>
              <div className="grid grid-cols-1 gap-2">
                <Input
                  type="password"
                  value={backupConfirmPassword}
                  onChange={(e) => setBackupConfirmPassword(e.target.value)}
                  placeholder="Confirm password (optional if code provided)"
                  className="h-7 text-xs"
                />
                <Input
                  type="text"
                  value={backupConfirmCode}
                  onChange={(e) => setBackupConfirmCode(e.target.value)}
                  placeholder="Current 2FA or backup code"
                  className="h-7 text-xs"
                />
              </div>
            </div>
          ) : (
            <p className="text-[10px] text-muted-foreground italic">2FA is currently disabled.</p>
          )}
        </CardContent>
      </Card>

      <Dialog open={is2FADialogOpen} onOpenChange={(open) => {
        if (!open && !is2FAEnabled) {
          // Auto-disable or cleanup if setup skipped
          setSetupStep('password');
        }
        setIs2FADialogOpen(open);
      }}>
        <DialogContent className="rounded-[25px] border-border/40 max-w-[400px]">
          <DialogTitle className="text-sm font-semibold flex items-center gap-2">
            <HugeiconsIcon icon={Shield} className="h-4 w-4 text-primary"  />
            Two-Factor Authentication Setup
          </DialogTitle>

          <div className="py-4">
            {setupStep === 'password' && (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <Label className="text-xs font-semibold">Confirm Password</Label>
                  <p className="text-[11px] text-muted-foreground mb-2">Please enter your account password to proceed with 2FA setup.</p>
                  <Input
                    type="password"
                    placeholder="Enter password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="rounded-[12px] h-9 text-xs"
                  />
                </div>
                <Button
                  className="w-full h-9 text-xs rounded-[12px]"
                  onClick={handlePasswordConfirm}
                  disabled={isSettingUp}
                >
                  {isSettingUp ? "Verifying..." : "Continue"}
                </Button>
              </div>
            )}

            {setupStep === 'method' && (
              <div className="space-y-4">
                <div className="space-y-1 text-center mb-4">
                  <h4 className="text-xs font-semibold">Choose a Method</h4>
                  <p className="text-[11px] text-muted-foreground">Select how you want to receive your verification codes.</p>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  <Button
                    variant="outline"
                    className="h-auto py-3 px-4 flex flex-col items-start gap-1 rounded-[12px] border-border/60 hover:border-primary/50 hover:bg-primary/5"
                    onClick={() => setSetupStep('totp')}
                  >
                    <div className="flex items-center gap-2">
                      <HugeiconsIcon icon={Shield} className="h-4 w-4 text-primary"  />
                      <span className="text-xs font-semibold">Authenticator App</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground text-left">Use Google Authenticator, Authy, or Microsoft Authenticator.</p>
                  </Button>

                </div>
              </div>
            )}

            {setupStep === 'totp' && (
              <div className="space-y-4 flex flex-col items-center text-center">
                <div className="space-y-1">
                  <h4 className="text-xs font-semibold">Scan QR Code</h4>
                  <p className="text-[11px] text-muted-foreground">Scan this code with your authenticator app (Google Authenticator, Authy, etc.)</p>
                </div>

                <div className="bg-white p-4 rounded-lg inline-block">
                  <QRCodeSVG value={`otpauth://totp/Genofx:${user?.email || 'User'}?secret=${mfaSecret}&issuer=Genofx`} size={150} />
                </div>

                <div className="w-full text-left space-y-1">
                  <Label className="text-[10px] text-muted-foreground">Manual Code</Label>
                  <div className="p-2 bg-muted rounded-lg text-[10px] font-mono break-all border border-border/50">
                    {mfaSecret}
                  </div>
                </div>

                <Button className="w-full h-9 text-xs rounded-[12px]" onClick={() => setSetupStep('verify')}>
                  Next: Verify Code
                </Button>
              </div>
            )}

            {setupStep === 'verify' && (
              <div className="space-y-4 flex flex-col items-center text-center">
                <div className="space-y-1">
                  <h4 className="text-xs font-semibold">Enter Verification Code</h4>
                  <p className="text-[11px] text-muted-foreground">Enter the 6-digit code from your authenticator app.</p>
                </div>

                <InputOTP
                  maxLength={6}
                  value={mfaCode}
                  onChange={setMfaCode}
                >
                  <InputOTPGroup className="gap-2">
                    <InputOTPSlot index={0} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={1} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={2} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={3} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={4} className="rounded-lg border-border/60" />
                    <InputOTPSlot index={5} className="rounded-lg border-border/60" />
                  </InputOTPGroup>
                </InputOTP>

                <div className="w-full flex gap-2">
                  <Button variant="outline" className="flex-1 h-9 text-xs rounded-[12px]" onClick={() => setSetupStep('totp')}>
                    Back
                  </Button>
                  <Button
                    className="flex-1 h-9 text-xs rounded-[12px]"
                    onClick={handleVerify2FA}
                    disabled={isSettingUp || mfaCode.length !== 6}
                  >
                    {isSettingUp ? "Enabling..." : "Enable 2FA"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={backupCodesDialogOpen} onOpenChange={setBackupCodesDialogOpen}>
        <DialogContent className="rounded-[25px] border-border/40 max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Backup Codes</DialogTitle>
            <DialogDescription className="text-xs">
              Save these codes in a safe place. Each code can be used once if you lose access to your authenticator app.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {latestBackupCodes.length ? latestBackupCodes.map((code) => (
                <div key={code} className="text-[11px] font-mono px-2 py-1 rounded border border-border/50 bg-muted/30 text-center">
                  {code}
                </div>
              )) : (
                <p className="text-xs text-muted-foreground col-span-2">No newly generated backup codes in this session.</p>
              )}
            </div>
            <DialogFooter>
              <Button variant="outline" className="h-8 text-xs" onClick={copyBackupCodes} disabled={!latestBackupCodes.length}>
                Copy Codes
              </Button>
              <Button className="h-8 text-xs" onClick={() => setBackupCodesDialogOpen(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={disableDialogOpen} onOpenChange={setDisableDialogOpen}>
        <DialogContent className="rounded-[25px] border-border/40 max-w-[420px]">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Disable 2FA</DialogTitle>
            <DialogDescription className="text-xs">
              Confirm with your password or a valid 2FA/backup code to disable two-factor authentication.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input
              type="password"
              value={disableConfirmPassword}
              onChange={(e) => setDisableConfirmPassword(e.target.value)}
              placeholder="Current password"
              className="h-8 text-xs"
            />
            <Input
              type="text"
              value={disableConfirmCode}
              onChange={(e) => setDisableConfirmCode(e.target.value)}
              placeholder="2FA or backup code"
              className="h-8 text-xs"
            />
            <DialogFooter>
              <Button
                variant="outline"
                className="h-8 text-xs"
                onClick={() => {
                  setDisableDialogOpen(false);
                  setDisableConfirmPassword("");
                  setDisableConfirmCode("");
                }}
              >
                Cancel
              </Button>
              <Button className="h-8 text-xs" onClick={disable2FA} disabled={isDisabling2FA}>
                {isDisabling2FA ? "Disabling..." : "Disable 2FA"}
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Add to imports at top (I'll need to do a separate edit for imports if not careful, but I'll add logic first)
// Actually, I should check if I can add imports easily. I'll assume I can add the import in a separate block or if I view the top first.
// Account Sharing â€” replaced old workspace-based TeamSettings
const SERVICES = [
  { value: 'ai', label: 'AI agent chatbot' },
  { value: 'functions', label: 'Functions' },
  { value: 'pages', label: 'Pages' },
  { value: 'database', label: 'Database' },
  { value: 'storage', label: 'Storage' },
  { value: 'hosting', label: 'Hosting' },
  { value: 'jobs', label: 'Jobs' },
  { value: 'secrets', label: 'Secrets' },
  { value: 'domains', label: 'Domains' },
  { value: 'marketplace', label: 'Marketplace' },
];

function TeamSettings({
  currentWorkspaceId,
}: {
  currentWorkspaceId: string;
}) {
  const authFetch = useAuthFetch();
  const [invites, setInvites] = useState<any[]>([]);
  const [shared, setShared] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [selectedServices, setSelectedServices] = useState<string[]>(SERVICES.map(s => s.value));
  const [sending, setSending] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/account/invites');
      if (res.ok) {
        const d = await res.json();
        setInvites(d.invites || []);
        setShared(d.shared || []);
      }
    } catch {} finally { setLoading(false); }
  }, [authFetch]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const handleInvite = async () => {
    if (!email.trim()) return;
    setSending(true);
    try {
      const res = await authFetch('/api/account/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), services: selectedServices }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok) { toast.success(`Invite sent to ${email}`); setEmail(''); fetchData(); }
      else toast.error(d.error || 'Failed to send invite');
    } catch { toast.error('Failed to send invite'); }
    finally { setSending(false); }
  };

  const handleRevoke = async (inviteId: string) => {
    await authFetch(`/api/account/invites/${inviteId}`, { method: 'DELETE' });
    fetchData();
    toast.success('Access revoked');
  };

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold ">Account Sharing</h3>
        <p className="text-sm text-muted-foreground mt-1">
          Invite others to access your account with limited permissions. They'll see a "Switch Account" option in their sidebar.
        </p>
      </div>

      {/* Invite card */}
      <Card className="border-border/40 rounded-[24px]">
        <CardHeader className="pb-3 border-b border-border/40">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <HugeiconsIcon icon={UserPlus} className="h-4 w-4 text-primary"  />
            Invite by Email
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-5 space-y-4">
          <div className="space-y-1.5">
            <Label className="text-[10px] font-semibold text-muted-foreground ">Email address</Label>
            <Input
              type="email"
              placeholder="friend@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleInvite()}
              className="rounded-xl h-10 text-sm"
            />
            <p className="text-[11px] text-muted-foreground">Works for both existing GenofX users and new signups.</p>
          </div>

          {/* Services this invitee may access */}
          <div className="space-y-2">
            <Label className="text-[10px] font-semibold text-muted-foreground  block">Allowed services</Label>
            <div className="flex flex-wrap gap-1.5">
              {SERVICES.map(s => {
                const on = selectedServices.includes(s.value);
                return (
                  <button
                    key={s.value}
                    type="button"
                    onClick={() => setSelectedServices(prev => on ? prev.filter(v => v !== s.value) : [...prev, s.value])}
                    className={`px-2.5 py-1 rounded-full text-[11px] border transition-all ${on ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border/40 text-muted-foreground hover:border-border'}`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-muted-foreground">Toggle the services this person can use on your account.</p>
          </div>

          <Button
            className="w-full sm:w-auto rounded-xl"
            onClick={handleInvite}
            disabled={sending || !email.trim()}
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <HugeiconsIcon icon={UserPlus} className="h-4 w-4 mr-2"  />}
            Send Invitation
          </Button>
        </CardContent>
      </Card>

      {/* Pending / active invites */}
      <Card className="border-border/40 rounded-[24px]">
        <CardHeader className="pb-3 border-b border-border/40">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <HugeiconsIcon icon={Users} className="h-4 w-4"  />
            Sent Invites
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="space-y-2">
              {[1,2].map(i => <div key={i} className="h-14 rounded-xl bg-muted/30 animate-pulse" />)}
            </div>
          ) : invites.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">No invites sent yet.</p>
          ) : (
            <div className="space-y-2">
              {invites.map(inv => (
                <div key={inv.id} className="flex items-center justify-between p-3 rounded-xl border border-border/30 hover:bg-muted/20">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{inv.invitee_email}</p>
                    <div className="flex gap-1.5 mt-1 flex-wrap">
                      {inv.can_use_apps && <span className="text-[9px] bg-blue-500/10 text-blue-400 border border-blue-500/20 px-1.5 py-0.5 rounded-full">Apps</span>}
                      {inv.can_use_compute && <span className="text-[9px] bg-sky-500/10 text-sky-400 border border-sky-500/20 px-1.5 py-0.5 rounded-full">Compute</span>}
                      {inv.can_access_files && <span className="text-[9px] bg-amber-500/10 text-amber-400 border border-amber-500/20 px-1.5 py-0.5 rounded-full">Files ({inv.file_access})</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 ml-3 flex-shrink-0">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${inv.status === 'accepted' ? 'bg-green-500/10 text-green-500' : inv.status === 'revoked' ? 'bg-red-500/10 text-red-400' : 'bg-yellow-500/10 text-yellow-500'}`}>
                      {inv.status}
                    </span>
                    {inv.status !== 'revoked' && (
                      <button
                        onClick={() => handleRevoke(inv.id)}
                        className="h-7 w-7 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                      >
                        <HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5"  />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function MailSettings({ currentWorkspaceId }: { currentWorkspaceId: string }) {
  const authFetch = useAuthFetch();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [settings, setSettings] = useState({
    smtpHost: "",
    smtpPort: "587",
    smtpUser: "",
    smtpPass: "",
    smtpSecure: false,
    mailFromEmail: "",
    mailFromName: "Genofx"
  });

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await authFetch(`/api/workspaces/${currentWorkspaceId}/mail-settings`);
        if (res.ok) {
          const data = await res.json();
          setSettings(prev => ({ ...prev, ...data }));
        }
      } catch (err) {
        if (err instanceof Error && err.message !== "Unauthorized") {
          console.error("Failed to fetch mail settings", err);
        }
      } finally {
        setLoading(false);
      }
    };
    if (currentWorkspaceId) fetchSettings();
  }, [currentWorkspaceId, authFetch]);

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await authFetch(`/api/workspaces/${currentWorkspaceId}/mail-settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(settings)
      });
      if (res.ok) {
        toast.success("Mail settings saved");
      }
    } catch (err) {
      if (err instanceof Error && err.message !== "Unauthorized") {
        toast.error("Failed to save settings");
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await authFetch(`/api/workspaces/${currentWorkspaceId}/test-mail`, {
        method: "POST"
      });
      if (res.ok) {
        toast.success("Test email sent!");
      } else {
        toast.error("Test email failed");
      }
    } catch (err) {
      if (err instanceof Error && err.message !== "Unauthorized") {
        toast.error("Error sending test email");
      }
    } finally {
      setTesting(false);
    }
  };

  if (loading) return (
    <div className="p-12 flex flex-col items-center justify-center text-muted-foreground bg-muted/5 rounded-[24px] border-2 border-dashed border-border/40">
      <Loader2 className="h-10 w-10 animate-spin text-primary/40 mb-4" />
      <p className="text-sm font-medium">Loading mail configuration...</p>
    </div>
  );

  return (
    <div className="space-y-6 flex flex-col min-w-0">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold  mb-1">Mail Configuration</h3>
          <p className="text-xs text-muted-foreground">Configure SMTP settings for outgoing emails</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={handleTest} disabled={testing || saving} className="h-9 px-4 text-xs rounded-[12px] border-border/60 hover:bg-muted/50 transition-all font-semibold">
            {testing ? <Loader2 className="h-3 w-3 animate-spin mr-2" /> : <HugeiconsIcon icon={Mail} className="h-3 w-3 mr-2"  />}
            {testing ? "Testing..." : "Send Test Email"}
          </Button>
          <Button size="sm" onClick={handleSave} disabled={saving} className="h-9 px-6 text-xs rounded-[12px] bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm transition-all font-semibold">
            {saving ? <Loader2 className="h-3 w-3 animate-spin mr-2" /> : <HugeiconsIcon icon={Check} className="h-3 w-3 mr-2"  />}
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>

      <Card className="border-border/40 bg-background/50 overflow-hidden rounded-[24px] shadow-sm">
        <CardHeader className="pb-4 border-b border-border/40 bg-muted/5">
          <CardTitle className="text-[10px] flex items-center gap-2 font-semibold text-muted-foreground">
            <HugeiconsIcon icon={Server} className="h-3.5 w-3.5 text-primary/60"  />
            SMTP Server
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="space-y-2 md:col-span-2">
              <Label className="text-[11px] font-semibold text-muted-foreground  ml-1">SMTP Host</Label>
              <Input
                placeholder="smtp.example.com"
                value={settings.smtpHost}
                onChange={e => setSettings({ ...settings, smtpHost: e.target.value })}
                className="h-10 text-xs rounded-[14px] border-border/60 focus:ring-primary/10 bg-background"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[11px] font-semibold text-muted-foreground  ml-1">Port</Label>
              <Input
                placeholder="587"
                value={settings.smtpPort}
                onChange={e => setSettings({ ...settings, smtpPort: e.target.value })}
                className="h-10 text-xs rounded-[14px] border-border/60 focus:ring-primary/10 bg-background"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <Label className="text-[11px] font-semibold text-muted-foreground  ml-1">Username</Label>
              <Input
                placeholder="User / Email"
                value={settings.smtpUser}
                onChange={e => setSettings({ ...settings, smtpUser: e.target.value })}
                className="h-10 text-xs rounded-[14px] border-border/60 focus:ring-primary/10 bg-background"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[11px] font-semibold text-muted-foreground  ml-1">Password</Label>
              <Input
                type="password"
                placeholder="SMTP Password"
                value={settings.smtpPass}
                onChange={e => setSettings({ ...settings, smtpPass: e.target.value })}
                className="h-10 text-xs rounded-[14px] border-border/60 focus:ring-primary/10 bg-background"
              />
            </div>
          </div>

          <div className="flex items-center justify-between p-4 rounded-[18px] bg-muted/20 border border-border/40 transition-colors hover:bg-muted/30">
            <div className="space-y-0.5">
              <Label className="text-xs font-semibold">Secure Connection (SSL/TLS)</Label>
              <p className="text-[10px] text-muted-foreground">Always use encrypted connection for security</p>
            </div>
            <Switch
              checked={settings.smtpSecure}
              onCheckedChange={checked => setSettings({ ...settings, smtpSecure: checked })}
              className="data-[state=checked]:bg-primary"
            />
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/40 bg-background/50 overflow-hidden rounded-[24px] shadow-sm">
        <CardHeader className="pb-4 border-b border-border/40 bg-muted/5">
          <CardTitle className="text-[10px] flex items-center gap-2 font-semibold text-muted-foreground">
            <HugeiconsIcon icon={User} className="h-3.5 w-3.5 text-primary/60"  />
            Sender Identity
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <Label className="text-[11px] font-semibold text-muted-foreground  ml-1">Sender Name</Label>
              <Input
                placeholder="Genofx Team"
                value={settings.mailFromName}
                onChange={e => setSettings({ ...settings, mailFromName: e.target.value })}
                className="h-10 text-xs rounded-[14px] border-border/60"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-[11px] font-semibold text-muted-foreground  ml-1">Sender Email</Label>
              <Input
                placeholder="no-reply@genofx.com"
                value={settings.mailFromEmail}
                onChange={e => setSettings({ ...settings, mailFromEmail: e.target.value })}
                className="h-10 text-xs rounded-[14px] border-border/60"
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// IntegrationsSettings removed - now handled by /discover/integrations marketplace

function NotificationsSettings() {
  const authFetch = useAuthFetch();
  const [settings, setSettings] = useState<any>({
    securityAlerts: true,
    automationFailures: true,
    marketingUpdates: false,
    compactMode: false
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const response = await authFetch("/api/profile");
        if (response.ok) {
          const data = await response.json();
          if (data.settings) {
            setSettings({ ...settings, ...data.settings });
          }
        }
      } catch (error) {
        if (error instanceof Error && error.message !== "Unauthorized") {
          console.error("Error fetching settings:", error);
        }
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, [authFetch]);

  const updateSetting = async (key: string, value: any) => {
    const newSettings = { ...settings, [key]: value };
    setSettings(newSettings);

    try {
      await authFetch("/api/profile/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newSettings)
      });
      toast.success("Settings saved");
    } catch (error) {
      if (error instanceof Error && error.message === "Unauthorized") return;
      toast.error("Failed to save settings");
    }
  };

  if (loading) return <div className="p-4 text-xs text-muted-foreground">Loading settings...</div>;

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold mb-1">Notifications</h3>
        <p className="text-xs text-muted-foreground">Control how and when you receive alerts</p>
      </div>
      <Card className="subtle-shadow">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs">Email Notifications</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-xs">Security alerts</Label>
              <p className="text-[10px] text-muted-foreground">Get notified about new logins and security changes</p>
            </div>
            <Switch
              checked={settings.securityAlerts}
              onCheckedChange={(v) => updateSetting('securityAlerts', v)}
            />
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-xs">Automation failures</Label>
              <p className="text-[10px] text-muted-foreground">Instant alerts when an automation task fails</p>
            </div>
            <Switch
              checked={settings.automationFailures}
              onCheckedChange={(v) => updateSetting('automationFailures', v)}
            />
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-xs">Marketing updates</Label>
              <p className="text-[10px] text-muted-foreground">New features and marketplace releases</p>
            </div>
            <Switch
              checked={settings.marketingUpdates}
              onCheckedChange={(v) => updateSetting('marketingUpdates', v)}
            />
          </div>
        </CardContent>
      </Card>
      <Card className="subtle-shadow mt-4">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs">Interface Options</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-xs">Compact Mode</Label>
              <p className="text-[10px] text-muted-foreground">Make the UI denser for larger screens</p>
            </div>
            <Switch
              checked={settings.compactMode}
              onCheckedChange={(v) => updateSetting('compactMode', v)}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

// Accent Color Picker Component â€” allows changing the primary accent color
// The default accent is #3C24DB. Changing it applies a CSS custom property override.
function AccentColorPicker() {
  const authFetch = useAuthFetch();
  const DEFAULT_ACCENT = '#3C24DB';

  const presets = [
    { name: 'Purple', color: '#3C24DB' },
    { name: 'Blue', color: '#2563eb' },
    { name: 'Teal', color: '#0d9488' },
    { name: 'Green', color: '#16a34a' },
    { name: 'Orange', color: '#ea580c' },
    { name: 'Rose', color: '#e11d48' },
    { name: 'Amber', color: '#d97706' },
    { name: 'Indigo', color: '#4f46e5' },
    { name: 'Cyan', color: '#0891b2' },
    { name: 'Slate', color: '#475569' },
  ];

  const [accentColor, setAccentColorState] = useState(() => {
    return localStorage.getItem('genofx:accent-color') || DEFAULT_ACCENT;
  });
  const [customColor, setCustomColor] = useState(accentColor);

  const applyAccent = useCallback((hex: string) => {
    // Convert hex to HSL for CSS custom property
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0;
    const l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
        case g: h = ((b - r) / d + 2) / 6; break;
        case b: h = ((r - g) / d + 4) / 6; break;
      }
    }
    const hDeg = Math.round(h * 360);
    const sPct = Math.round(s * 100);
    const lPct = Math.round(l * 100);
    document.documentElement.style.setProperty('--primary', `${hDeg} ${sPct}% ${lPct}%`);
    document.documentElement.style.setProperty('--accent', `${hDeg} ${sPct}% ${lPct}%`);
    // Sync the background glow to match the chosen accent color
    document.documentElement.style.setProperty('--glow-purple', `${hDeg} ${sPct}% ${lPct}%`);
    document.documentElement.style.setProperty('--ring', `${hDeg} ${sPct}% ${lPct}%`);
    document.documentElement.style.setProperty('--sidebar-primary', `${hDeg} ${sPct}% ${lPct}%`);
    document.documentElement.style.setProperty('--sidebar-ring', `${hDeg} ${sPct}% ${lPct}%`);

    localStorage.setItem('genofx:accent-color', hex);
    setAccentColorState(hex);
    setCustomColor(hex);

    // Persist to backend (fire-and-forget)
    authFetch("/api/profile/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accentColor: hex })
    }).catch(() => {});
  }, [authFetch]);

  return (
    <Card className="subtle-shadow border-border/40 bg-background/50">
      <CardHeader className="pb-2">
        <CardTitle className="text-xs">Theme Color</CardTitle>
        <CardDescription className="text-xs">This replaces the primary accent color throughout the interface</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-5 sm:grid-cols-10 gap-2">
          {presets.map(p => (
            <button
              key={p.name}
              onClick={() => applyAccent(p.color)}
              className={`group flex flex-col items-center gap-1.5 transition-all`}
              title={p.name}
            >
              <div
                className={`w-8 h-8 rounded-full border-2 transition-all ${
                  accentColor === p.color
                    ? 'border-foreground scale-110 ring-2 ring-offset-2 ring-offset-background'
                    : 'border-transparent hover:scale-105'
                }`}
                style={{ backgroundColor: p.color, boxShadow: accentColor === p.color ? `0 0 12px ${p.color}40` : undefined }}
              />
              <span className="text-[9px] font-medium text-muted-foreground">{p.name}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 pt-2">
          <label className="text-xs font-medium text-muted-foreground">Custom:</label>
          <input
            type="color"
            value={customColor}
            onChange={(e) => setCustomColor(e.target.value)}
            onBlur={() => applyAccent(customColor)}
            className="w-8 h-8 rounded-lg border border-border cursor-pointer"
          />
          <span className="text-xs font-mono text-muted-foreground">{customColor}</span>
          {accentColor !== DEFAULT_ACCENT && (
            <Button variant="ghost" size="sm" className="text-xs h-7 ml-auto" onClick={() => applyAccent(DEFAULT_ACCENT)}>
              Reset to default
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function AppearanceSettings() {
  const { theme, setTheme } = useTheme();
  const [sfxOn, setSfxOn] = useState<boolean>(sfxIsEnabled);
  const authFetch = useAuthFetch();

  const updateTheme = async (newTheme: string) => {
    setTheme(newTheme);
    try {
      // Also persist to DynamoDB settings
      await authFetch("/api/profile/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: newTheme })
      });
    } catch (error) {
      if (error instanceof Error && error.message !== "Unauthorized") {
        console.error("Failed to persist theme setting");
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Theme Section */}
      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold mb-1">Appearance</h3>
          <p className="text-xs text-muted-foreground">Customize the look and feel of your dashboard</p>
        </div>
        <Card className="subtle-shadow border-border/40 bg-background/50">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs">Theme Preference</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <button
                onClick={() => updateTheme('system')}
                className={`flex flex-col gap-2 p-2 rounded-[15px] border-2 transition-all ${theme === 'system' ? 'border-primary bg-primary/5' : 'border-border/50 hover:border-border'}`}
              >
                <div className="h-12 w-full rounded-[10px] bg-gradient-to-br from-white to-neutral-950 border border-border flex items-center justify-center overflow-hidden relative">
                  <HugeiconsIcon icon={Monitor} className="h-5 w-5 text-gray-500 z-10"  />
                </div>
                <span className="text-[10px] font-medium text-center">System</span>
              </button>
              <button
                onClick={() => updateTheme('light')}
                className={`flex flex-col gap-2 p-2 rounded-[15px] border-2 transition-all ${theme === 'light' ? 'border-primary bg-primary/5' : 'border-border/50 hover:border-border'}`}
              >
                <div className="h-12 w-full rounded-[10px] bg-white border border-border flex items-center justify-center">
                  <HugeiconsIcon icon={Sun} className="h-5 w-5 text-yellow-500"  />
                </div>
                <span className="text-[10px] font-medium text-center">Light</span>
              </button>
              <button
                onClick={() => updateTheme('dark')}
                className={`flex flex-col gap-2 p-2 rounded-[15px] border-2 transition-all ${theme === 'dark' ? 'border-primary bg-primary/5' : 'border-border/50 hover:border-border'}`}
              >
                <div className="h-12 w-full rounded-[10px] bg-neutral-900 border border-border flex items-center justify-center">
                  <HugeiconsIcon icon={Moon} className="h-5 w-5 text-neutral-400"  />
                </div>
                <span className="text-[10px] font-medium text-center">Dark</span>
              </button>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold mb-1">Interface sounds</h3>
          <p className="text-xs text-muted-foreground">Short sounds on clicks, success and errors. Your choice is saved in this browser.</p>
        </div>
        <Card className="subtle-shadow border-border/40 bg-background/50">
          <CardContent className="flex items-center justify-between gap-4 py-4">
            <span className="text-sm">Play sounds</span>
            <Switch checked={sfxOn} onCheckedChange={(on: boolean) => { sfxSetEnabled(on); setSfxOn(on); if (on) playSfx("success"); }} aria-label="Play interface sounds" />
          </CardContent>
        </Card>
      </div>

      <Separator className="opacity-50" />

      {/* Accent Color / Theme Color Section */}
      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold mb-1">Accent Color</h3>
          <p className="text-xs text-muted-foreground">Choose the primary accent color used across your workspace</p>
        </div>
        <AccentColorPicker />
      </div>

      <Separator className="opacity-50" />

      {/* Layout Mode Section */}
      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold mb-1">View Mode</h3>
          <p className="text-xs text-muted-foreground">Choose between the dashboard sidebar view or the full Cloud OS desktop experience.</p>
        </div>
        <CloudOSToggle />
      </div>

      <Separator className="opacity-50" />

      <div className="space-y-4">
        <div>
          <h3 className="text-sm font-semibold mb-1">Accessibility Quick Settings</h3>
          <p className="text-xs text-muted-foreground">Essential accessibility options for quick access</p>
        </div>
        <AccessibilitySettings isQuickSettings={true} />
      </div>
    </div>
  );
}

function DeveloperSettings() {
  const authFetch = useAuthFetch();
  const [apiKeys, setApiKeys] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchApiKeys = async () => {
      try {
        const response = await authFetch("/api/profile");
        if (response.ok) {
          const data = await response.json();
          if (data.settings?.apiKeys) {
            setApiKeys(data.settings.apiKeys);
          }
        }
      } catch (error) {
        if (error instanceof Error && error.message !== "Unauthorized") {
          console.error("Error fetching API keys:", error);
        }
      } finally {
        setLoading(false);
      }
    };
    fetchApiKeys();
  }, [authFetch]);

  const generateKey = async () => {
    const newKey = {
      id: Math.random().toString(36).substring(7),
      key: `gfx_${Math.random().toString(36).substring(2, 15)}`,
      created: new Date().toISOString()
    };
    const updatedKeys = [...apiKeys, newKey];
    setApiKeys(updatedKeys);

    try {
      await authFetch("/api/profile/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKeys: updatedKeys })
      });
      toast.success("API key generated");
    } catch (error) {
      if (error instanceof Error && error.message === "Unauthorized") return;
      toast.error("Failed to save API key");
    }
  };

  const deleteKey = async (id: string) => {
    const updatedKeys = apiKeys.filter(k => k.id !== id);
    setApiKeys(updatedKeys);

    try {
      await authFetch("/api/profile/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ apiKeys: updatedKeys })
      });
      toast.success("API key deleted");
    } catch (error) {
      if (error instanceof Error && error.message === "Unauthorized") return;
      toast.error("Failed to delete API key");
    }
  };

  if (loading) return <div className="p-4 text-xs text-muted-foreground">Loading settings...</div>;

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold mb-1">Developer</h3>
        <p className="text-xs text-muted-foreground">Manage your API access and developer tools</p>
      </div>
      <Card className="subtle-shadow">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs">API Keys</CardTitle>
          <CardDescription className="text-[10px]">Use these keys to authenticate with the Genofx API</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {apiKeys.length === 0 ? (
            <div className="p-3 border-2 border-dashed border-border/50 rounded-[15px] flex flex-col items-center gap-2">
              <HugeiconsIcon icon={Code} className="h-8 w-8 text-muted-foreground/50"  />
              <p className="text-[11px] text-muted-foreground text-center">You haven't generated any API keys yet.</p>
              <Button size="sm" onClick={generateKey} className="h-7 text-[10px] rounded-[10px]">Generate New Key</Button>
            </div>
          ) : (
            <div className="space-y-2">
              {(apiKeys || []).map((k) => (
                <div key={k.id} className="flex items-center justify-between p-2 border border-border/50 rounded-md">
                  <div className="flex flex-col">
                    <code className="text-[10px] font-mono bg-muted px-1 rounded">{k.key.substring(0, 8)}...{k.key.substring(k.key.length - 4)}</code>
                    <span className="text-[9px] text-muted-foreground">Created: {new Date(k.created).toLocaleDateString()}</span>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => deleteKey(k.id)} className="h-6 w-6 p-0 text-red-500">
                    <HugeiconsIcon icon={Trash2} className="h-3 w-3"  />
                  </Button>
                </div>
              ))}
              <Button size="sm" onClick={generateKey} className="h-7 text-[10px] rounded-[10px] w-full mt-2">Generate New Key</Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function AccessibilitySettings({ isQuickSettings = false }: { isQuickSettings?: boolean }) {
  const authFetch = useAuthFetch();
  const [settings, setSettings] = useState<any>({
    highContrast: false,
    reducedMotion: false,
    textSize: "medium",
    screenReader: false,
    focusIndicator: true,
    colorBlindness: "none"
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const response = await authFetch("/api/profile");
        if (response.ok) {
          const data = await response.json();
          if (data.settings) {
            setSettings({
              highContrast: data.settings.highContrast || false,
              reducedMotion: data.settings.reducedMotion || false,
              textSize: data.settings.textSize || "medium",
              screenReader: data.settings.screenReader || false,
              focusIndicator: data.settings.focusIndicator !== undefined ? data.settings.focusIndicator : true,
              colorBlindness: data.settings.colorBlindness || "none"
            });
          }
        }
      } catch (error) {
        if (error instanceof Error && error.message !== "Unauthorized") {
          console.error("Error fetching accessibility settings:", error);
        }
      } finally {
        setLoading(false);
      }
    };
    fetchSettings();
  }, [authFetch]);

  const updateSetting = async (key: string, value: any) => {
    const newSettings = { ...settings, [key]: value };
    setSettings(newSettings);

    try {
      await authFetch("/api/profile/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(newSettings)
      });
      toast.success("Settings saved");
    } catch (error) {
      if (error instanceof Error && error.message === "Unauthorized") return;
      toast.error("Failed to save settings");
    }
  };

  if (loading) return <div className="p-4 text-xs text-muted-foreground">Loading settings...</div>;

  return (
    <div className="space-y-4">
      {!isQuickSettings && (
        <div>
          <h3 className="text-sm font-semibold mb-1">Accessibility</h3>
          <p className="text-xs text-muted-foreground">Make Genofx easier to use for everyone</p>
        </div>
      )}
      <Card className={`${isQuickSettings ? 'border-border/40 bg-background/50' : 'subtle-shadow'}`}>
        <CardContent className="p-4 space-y-4">
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-xs">High Contrast Mode</Label>
              <p className="text-[10px] text-muted-foreground">Increase contrast for better readability</p>
            </div>
            <Switch
              checked={settings.highContrast}
              onCheckedChange={(v) => updateSetting('highContrast', v)}
            />
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-xs">Reduced Motion</Label>
              <p className="text-[10px] text-muted-foreground">Disable animations and transitions</p>
            </div>
            <Switch
              checked={settings.reducedMotion}
              onCheckedChange={(v) => updateSetting('reducedMotion', v)}
            />
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-xs">Screen Reader Optimized</Label>
              <p className="text-[10px] text-muted-foreground">Enable better descriptions for screen readers</p>
            </div>
            <Switch
              checked={settings.screenReader}
              onCheckedChange={(v) => updateSetting('screenReader', v)}
            />
          </div>
          <Separator />
          <div className="flex items-center justify-between">
            <div className="space-y-0.5">
              <Label className="text-xs">Enhanced Focus Indicators</Label>
              <p className="text-[10px] text-muted-foreground">Make focused elements more visible</p>
            </div>
            <Switch
              checked={settings.focusIndicator}
              onCheckedChange={(v) => updateSetting('focusIndicator', v)}
            />
          </div>
          <Separator />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1">
              <Label className="text-xs">Text Size</Label>
              <Select
                value={settings.textSize}
                onValueChange={(v) => updateSetting('textSize', v)}
              >
                <SelectTrigger className="h-8 text-xs rounded-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="small">Small</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="large">Large</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Color Blindness Filter</Label>
              <Select
                value={settings.colorBlindness}
                onValueChange={(v) => updateSetting('colorBlindness', v)}
              >
                <SelectTrigger className="h-8 text-xs rounded-[10px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="protanopia">Protanopia (Red-Blind)</SelectItem>
                  <SelectItem value="deuteranopia">Deuteranopia (Green-Blind)</SelectItem>
                  <SelectItem value="tritanopia">Tritanopia (Blue-Blind)</SelectItem>
                  <SelectItem value="achromatopsia">Achromatopsia (No Color)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function PaymentsSettings({
  workspaces,
  currentWorkspaceId,
  setCurrentWorkspaceId,
}: {
  workspaces: { id: string; name: string }[];
  currentWorkspaceId: string;
  setCurrentWorkspaceId: (id: string) => void;
}) {
  const [gateways, setGateways] = useState<{ name: string; status: "Connected" | "Not Connected" }[]>([
    { name: "Stripe", status: "Connected" },
    { name: "PayPal", status: "Not Connected" },
  ]);
  const [publishableKey, setPublishableKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const authFetch = useAuthFetch();

  useEffect(() => {
    const fetchSettings = async () => {
      if (!currentWorkspaceId || currentWorkspaceId.startsWith('ws-')) return;
      try {
        const response = await authFetch(`/api/profile/settings?workspaceId=${currentWorkspaceId}`);
        if (response.ok) {
          const data = await response.json();
          const p = data.settings?.payments || {};
          if (p.gateways) setGateways(p.gateways);
          if (p.keys) {
            setPublishableKey(p.keys.publishableKey || "");
            setSecretKey(p.keys.secretKey || "");
          }
        }
      } catch (error) {
        if (error instanceof Error && error.message !== "Unauthorized") {
          console.error("Error fetching payment settings:", error);
        }
      }
    };
    fetchSettings();
  }, [currentWorkspaceId, authFetch]);

  const handleSaveKeys = async () => {
    try {
      const response = await authFetch("/api/profile/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: currentWorkspaceId,
          payments: {
            gateways,
            keys: { publishableKey, secretKey }
          }
        })
      });
      if (response.ok) {
        toast.success("Payment settings saved");
      }
    } catch (error) {
      if (error instanceof Error && error.message !== "Unauthorized") {
        toast.error("Failed to save payment settings");
      }
    }
  };

  return (
    <div className="space-y-3 flex flex-col flex-shrink min-w-0">
      <div>
        <h3 className="text-sm font-semibold mb-1">Payments</h3>
        <p className="text-xs text-muted-foreground">Configure payment gateways and processors</p>
      </div>
      <Card className="border-border/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs flex items-center gap-2">
            <HugeiconsIcon icon={Wallet} className="h-3 w-3"  />
            Workspace
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex items-center gap-2">
            <Select value={currentWorkspaceId} onValueChange={(v) => setCurrentWorkspaceId(v)}>
              <SelectTrigger className="h-7 text-xs w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(workspaces || []).map((w) => (
                  <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card className="border-border/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs flex items-center gap-2">
            <HugeiconsIcon icon={Wallet} className="h-3 w-3"  />
            Payment Gateways
          </CardTitle>
          <CardDescription className="text-xs">Connect your payment processors</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 flex flex-col flex-shrink min-w-0">
          {gateways.map((gateway, i) => (
            <div key={i} className="flex items-center justify-between p-2 border border-border/50 rounded-md">
              <div className="flex items-center gap-2">
                {(gateway.name === "Stripe" ? <HugeiconsIcon icon={Wallet} className="h-4 w-4" /> : <HugeiconsIcon icon={Wallet} className="h-4 w-4"  />)}
                <div>
                  <p className="text-xs font-medium">{gateway.name}</p>
                  <p className="text-xs text-muted-foreground">{gateway.status}</p>
                </div>
              </div>
              <Button size="sm" variant="outline" className="h-6 text-xs" onClick={() => {
                const nextGateways = gateways.map((g, idx) => idx === i ? { ...g, status: g.status === "Connected" ? "Not Connected" : "Connected" } as const : g);
                setGateways(nextGateways);
                // Also save to backend
                authFetch("/api/profile/settings", {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    workspaceId: currentWorkspaceId,
                    payments: { gateways: nextGateways }
                  })
                }).catch(console.error);
              }}>
                {gateway.status === "Connected" ? "Configure" : "Connect"}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="border-border/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs">API Keys</CardTitle>
          <CardDescription className="text-xs">Manage your payment API credentials</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 flex flex-col flex-shrink min-w-0">
          <div className="space-y-1">
            <Label className="text-xs">Publishable Key</Label>
            <Input placeholder="pk_test_..." className="h-7 text-xs font-mono" value={publishableKey} onChange={(e) => setPublishableKey(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Secret Key</Label>
            <Input type="password" placeholder="sk_test_..." className="h-7 text-xs font-mono" value={secretKey} onChange={(e) => setSecretKey(e.target.value)} />
          </div>
          <Button size="sm" className="h-6 text-xs mt-2" onClick={handleSaveKeys}>Save Keys</Button>
        </CardContent>
      </Card>
    </div>
  );
}

function SupportSettings() {
  const { isReady } = useInsightFlare();
  return (
    <div className="space-y-3 flex flex-col flex-shrink min-w-0">
      <div>
        <h3 className="text-sm font-semibold mb-1">Support</h3>
        <p className="text-xs text-muted-foreground">Chat with the GenofX team from here or from the chat button on any page.</p>
      </div>
      <Card className="border-border/50">
        <CardHeader className="pb-2">
          <CardTitle className="text-xs flex items-center gap-2">
            <HugeiconsIcon icon={MessageSquare} className="h-3 w-3"  />
            Chat with support
          </CardTitle>
          <CardDescription className="text-xs">Opens the support chat.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <Button size="sm" disabled={!isReady} onClick={() => (posthog as any).conversations?.open?.()}>Open support chat</Button>
          {!isReady && <p className="text-xs text-muted-foreground">Support chat is not available right now.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

function AllWorkspacesSettings({
  workspaces,
  currentWorkspaceId,
  setCurrentWorkspaceId,
  onCreate,
  onDelete,
  onLeave
}: {
  workspaces: Workspace[];
  currentWorkspaceId: string;
  setCurrentWorkspaceId: (id: string) => void;
  onCreate: () => void;
  onDelete: (id: string) => void;
  onLeave: (id: string) => void;
}) {
  const navigate = useNavigate();

  const handleSwitch = (id: string) => {
    // Update local storage and force hard refresh for clean state transition
    localStorage.setItem("genofx:current_workspace_id", id);
    const ws = workspaces.find(w => w.id === id);
    if (ws && ws.avatar_url) {
      localStorage.setItem("genofx:current_workspace:avatar", ws.avatar_url);
    } else {
      localStorage.removeItem("genofx:current_workspace:avatar");
    }

    toast.success("Switching workspace...");
    window.location.reload();
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-semibold ">All Workspaces</h3>
          <p className="text-sm text-muted-foreground">Manage and switch between your workspaces</p>
        </div>
        <Button onClick={onCreate} className="gap-2 rounded-[12px] bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm transition-all hover:scale-[1.02] active:scale-[0.98]">
          <HugeiconsIcon icon={Plus} className="h-4 w-4"  />
          Create New
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(workspaces || []).map((ws) => {
          const isCurrent = String(ws.id) === String(currentWorkspaceId);
          return (
            <div
              key={ws.id}
              className={`group relative flex flex-col justify-between p-5 rounded-[24px] border-2 transition-all duration-300 min-w-0 ${isCurrent
                ? "border-primary/20 bg-primary/[0.03] shadow-lg shadow-primary/5"
                : "border-border/40 bg-background/50 hover:border-primary/20 hover:bg-muted/30 hover:shadow-md"
                }`}
            >
              <div className="flex items-start justify-between mb-4 min-w-0">
                <div className="flex items-center gap-4 min-w-0 flex-1">
                  <div className={`flex-shrink-0 h-14 w-14 rounded-[18px] flex items-center justify-center text-xl font-semibold transition-transform group-hover:scale-105 shadow-sm ${isCurrent ? "bg-primary text-primary-foreground shadow-primary/20" : "bg-muted text-muted-foreground"
                    }`}>
                    {ws.avatar_url ? (
                      <img src={ws.avatar_url} alt={ws.name} className="h-full w-full object-cover rounded-[18px]" />
                    ) : (
                      ws.name[0]?.toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h4 className="font-semibold text-base leading-tight mb-1 truncate pr-2">{ws.name}</h4>
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full inline-block ${isCurrent ? "bg-green-500/10 text-green-600 dark:text-green-400" : "bg-muted text-muted-foreground"
                      }`}>
                      {isCurrent ? "Active Session" : "Workspace"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-auto pt-4 flex items-center gap-3">
                <Button
                  onClick={() => handleSwitch(ws.id)}
                  disabled={isCurrent}
                  variant={isCurrent ? "outline" : "default"}
                  className={`flex-1 h-9 text-xs font-semibold rounded-[12px] ${isCurrent
                    ? "border-primary/20 bg-transparent text-primary pointer-events-none opacity-80"
                    : "bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
                    }`}
                >
                  {isCurrent ? "Current Workspace" : "Switch to this"}
                </Button>

                {(ws.role === 'owner' || !ws.role) ? (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-9 w-9 rounded-[12px] text-muted-foreground hover:text-red-500 hover:bg-red-500/10" disabled={workspaces.length <= 1}>
                        <HugeiconsIcon icon={Trash2} className="h-4 w-4"  />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="rounded-[24px] z-[9999]">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Delete {ws.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This action cannot be undone. All data will be permanently removed.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="rounded-[12px]">Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => onDelete(ws.id)} className="bg-red-500 hover:bg-red-600 rounded-[12px]">Delete</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                ) : (
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="icon" className="h-9 w-9 rounded-[12px] text-muted-foreground hover:text-orange-500 hover:bg-orange-500/10">
                        <HugeiconsIcon icon={LogOut} className="h-4 w-4" />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="rounded-[24px] z-[9999]">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Leave {ws.name}?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Are you sure you want to leave this workspace? You will lose access to its content.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel className="rounded-[12px]">Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => onLeave(ws.id)} className="bg-orange-500 hover:bg-orange-600 rounded-[12px]">Leave</AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Create New Prompt */}
      {workspaces.length === 0 && (
        <div className="flex flex-col items-center justify-center p-12 mb-8 border-2 border-dashed border-border/40 rounded-[24px] bg-muted/5">
          <HugeiconsIcon icon={Building2} className="h-12 w-12 text-muted-foreground/30 mb-4"  />
          <h3 className="text-lg font-semibold text-foreground mb-2">No Workspaces Found</h3>
          <p className="text-sm text-muted-foreground mb-6 text-center max-w-sm">
            Create your first workspace to start collaborating with your team.
          </p>
          <Button onClick={onCreate} className="rounded-[14px] px-8">Create Workspace</Button>
        </div>
      )}
    </div>
  );
}

