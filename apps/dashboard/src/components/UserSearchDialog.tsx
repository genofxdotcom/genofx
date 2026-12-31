import * as React from "react"
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon as X, Search01Icon as Search, UserAdd01Icon as UserPlus } from '@hugeicons/core-free-icons';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog"
import { Command, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem } from "@/components/ui/command"
import { Skeleton } from "@/components/ui/skeleton"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { useAuthFetch } from "@/hooks/useAuthFetch"
import { useState, useEffect } from "react"
import { Loader2 } from "@/components/ui/loader2";

interface User {
    id: number | string;
    username: string;
    full_name: string;
    email: string;
    avatar_url?: string;
}

interface UserSearchDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSelectUser: (user: User) => void;
    isLoading?: boolean;
}

export function UserSearchDialog({ open, onOpenChange, onSelectUser, isLoading: paramsLoading }: UserSearchDialogProps) {
    const [query, setQuery] = useState("");
    const [results, setResults] = useState<User[]>([]);
    const [searching, setSearching] = useState(false);
    const authFetch = useAuthFetch();

    useEffect(() => {
        if (!open) {
            setQuery("");
            setResults([]);
        }
    }, [open]);

    useEffect(() => {
        const timer = setTimeout(async () => {
            if (query.length < 2) {
                setResults([]);
                return;
            }

            setSearching(true);
            try {
                // Use RDS-based collaboration user search endpoint
                const res = await authFetch(`/api/collaboration/users/search?q=${encodeURIComponent(query)}`);
                if (res.ok) {
                    const data = await res.json();
                    // Response format is { users: [...] }
                    setResults(Array.isArray(data.users) ? data.users : Array.isArray(data) ? data : []);
                }
            } catch (err) {
                console.error("Search failed", err);
            } finally {
                setSearching(false);
            }
        }, 500); // 500ms debounce for search

        return () => clearTimeout(timer);
    }, [query, authFetch]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-[400px] p-0 gap-0 overflow-hidden rounded-[20px] border-none shadow-2xl bg-popover">
                <DialogHeader className="px-4 py-3 border-b border-border/40 bg-muted/5">
                    <DialogTitle className="text-sm font-semibold flex items-center gap-2">
                        <HugeiconsIcon icon={UserPlus} className="h-4 w-4"  />
                        Invite Member
                    </DialogTitle>
                </DialogHeader>

                <div className="p-4 space-y-4">
                    <div className="relative">
                        <HugeiconsIcon icon={Search} className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"  />
                        <input
                            className="flex h-10 w-full rounded-[12px] border border-input bg-background px-9 py-3 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                            placeholder="Search by username or name..."
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            autoFocus
                        />
                        {searching && (
                            <div className="absolute right-3 top-1/2 -translate-y-1/2">
                                <Loader2 className="h-4 w-4 animate-spin text-primary" />
                            </div>
                        )}
                    </div>

                    <div className="min-h-[200px] max-h-[300px] overflow-y-auto space-y-2 rounded-[12px] border border-border/40 bg-zinc-950/95 backdrop-blur-sm p-2">
                        {searching && (
                            <div className="space-y-2">
                                {[...Array(3)].map((_, i) => (
                                    <div key={i} className="flex items-center gap-3 p-2">
                                        <Skeleton className="h-9 w-9 rounded-full bg-white/10" />
                                        <div className="flex-1 space-y-2">
                                            <Skeleton className="h-4 w-24 bg-white/10" />
                                            <Skeleton className="h-3 w-16 bg-white/10" />
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}

                        {!searching && query.length < 2 && (
                            <div className="flex flex-col items-center justify-center h-full py-8 text-muted-foreground text-center">
                                <HugeiconsIcon icon={Search} className="h-8 w-8 mb-2 opacity-20"  />
                                <p className="text-xs">Type at least 2 characters to search</p>
                            </div>
                        )}

                        {query.length >= 2 && !searching && results.length === 0 && (
                            <div className="flex flex-col items-center justify-center h-full py-8 text-muted-foreground text-center">
                                <HugeiconsIcon icon={X} className="h-8 w-8 mb-2 opacity-20"  />
                                <p className="text-xs">No users found</p>
                            </div>
                        )}

                        {!searching && results.map((user) => (
                            <button
                                key={user.id}
                                onClick={() => onSelectUser(user)}
                                className="flex items-center gap-3 w-full p-2 rounded-[10px] hover:bg-muted transition-colors text-left group"
                                disabled={paramsLoading}
                            >
                                <Avatar className="h-9 w-9 border border-border/50">
                                    <AvatarImage src={user.avatar_url} />
                                    <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                                        {user.username.substring(0, 2).toUpperCase()}
                                    </AvatarFallback>
                                </Avatar>
                                <div className="flex-1 overflow-hidden">
                                    <p className="text-sm font-semibold truncate group-hover:text-primary transition-colors">{user.full_name || user.username}</p>
                                    <p className="text-[10px] text-muted-foreground truncate">@{user.username}</p>
                                </div>
                                <HugeiconsIcon icon={UserPlus} className="h-4 w-4 text-muted-foreground/40 group-hover:text-primary opacity-0 group-hover:opacity-100 transition-all"  />
                            </button>
                        ))}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    )
}

