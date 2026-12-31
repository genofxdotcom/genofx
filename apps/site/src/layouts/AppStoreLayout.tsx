import { ReactNode } from "react";
import { Navbar } from "@/components/Navbar";

interface AppStoreLayoutProps {
    children: ReactNode;
}

export const AppStoreLayout = ({ children }: AppStoreLayoutProps) => {
    return (
        <div className="min-h-screen bg-background text-foreground flex flex-col">
            <Navbar />

            <main className="flex-1 container pt-24 py-8">
                {children}
            </main>

            <footer className="border-t border-border/40 py-6 md:px-8 md:py-0">
                <div className="container flex flex-col items-center justify-between gap-4 md:h-16 md:flex-row">
                    <p className="text-balance text-center text-xs text-muted-foreground md:text-left">
                        © {new Date().getFullYear()} GenOfX. All rights reserved.
                    </p>
                </div>
            </footer>
        </div>
    );
};
