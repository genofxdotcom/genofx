/**
 * PolarCheckoutCallback Component
 *
 * Handles the redirect back from Polar.sh after checkout.
 * Reads URL params to determine success, cancellation, or failure.
 * Uses Framer Motion springPop animation and Lumina design tokens.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert01Icon as AlertTriangle, Cancel01Icon as X, CheckmarkSquare01Icon as Check } from '@hugeicons/core-free-icons';
import { useSearchParams, Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { springPop } from '@/lib/motionVariants';
import { LUMINA } from '@/lib/luminaTokens';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';

/**
 * PolarCheckoutCallback - Displays checkout result based on URL params.
 *
 * URL params:
 * - ?success=true → Payment successful
 * - ?cancelled=true → User cancelled
 * - Otherwise → Error/failure state
 */
export function PolarCheckoutCallback() {
  const [searchParams] = useSearchParams();

  const isSuccess = searchParams.get('success') === 'true';
  const isCancelled = searchParams.get('cancelled') === 'true';

  // Success state
  if (isSuccess) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-4 ${LUMINA.heroGradient}`}
        aria-label="Checkout success"
      >
        <Card className={`w-full max-w-md ${LUMINA.cardBorder}`}>
          <CardContent className="p-8 flex flex-col items-center text-center gap-4">
            <motion.div
              variants={springPop}
              initial="initial"
              animate="animate"
              className="h-16 w-16 rounded-full bg-green-100 dark:bg-green-900/20 flex items-center justify-center"
            >
              <HugeiconsIcon icon={Check} className="h-8 w-8 text-green-600 dark:text-green-400"  />
            </motion.div>
            <div>
              <h2 className="text-xl font-semibold">Payment Successful</h2>
              <p className="text-sm text-muted-foreground mt-2">
                Your workspace has been upgraded to Enterprise. Enjoy ad-free Cloud OS with
                unlocked overusage.
              </p>
            </div>
            <Button asChild className="mt-2">
              <Link to="/settings" aria-label="Go to settings">
                Go to Settings
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Cancelled state
  if (isCancelled) {
    return (
      <div
        className={`min-h-screen flex items-center justify-center p-4 ${LUMINA.heroGradient}`}
        aria-label="Checkout cancelled"
      >
        <Card className={`w-full max-w-md ${LUMINA.cardBorder}`}>
          <CardContent className="p-8 flex flex-col items-center text-center gap-4">
            <motion.div
              variants={springPop}
              initial="initial"
              animate="animate"
              className="h-16 w-16 rounded-full bg-yellow-100 dark:bg-yellow-900/20 flex items-center justify-center"
            >
              <HugeiconsIcon icon={X} className="h-8 w-8 text-yellow-600 dark:text-yellow-400"  />
            </motion.div>
            <div>
              <h2 className="text-xl font-semibold">Checkout Cancelled</h2>
              <p className="text-sm text-muted-foreground mt-2">
                Your checkout was cancelled. No charges were made. You can try again anytime.
              </p>
            </div>
            <Button variant="outline" asChild className="mt-2">
              <Link to="/checkout" aria-label="Try checkout again">
                Try Again
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Failure/error state (no recognized params)
  return (
    <div
      className={`min-h-screen flex items-center justify-center p-4 ${LUMINA.heroGradient}`}
      aria-label="Checkout error"
    >
      <Card className={`w-full max-w-md ${LUMINA.cardBorder}`}>
        <CardContent className="p-8 flex flex-col items-center text-center gap-4">
          <motion.div
            variants={springPop}
            initial="initial"
            animate="animate"
            className="h-16 w-16 rounded-full bg-red-100 dark:bg-red-900/20 flex items-center justify-center"
          >
            <HugeiconsIcon icon={AlertTriangle} className="h-8 w-8 text-red-600 dark:text-red-400"  />
          </motion.div>
          <div>
            <h2 className="text-xl font-semibold">Something Went Wrong</h2>
            <p className="text-sm text-muted-foreground mt-2">
              We couldn't process your checkout. Please try again or contact support if the
              issue persists.
            </p>
          </div>
          <div className="flex gap-3 mt-2">
            <Button variant="outline" asChild>
              <Link to="/checkout" aria-label="Try checkout again">
                Try Again
              </Link>
            </Button>
            <Button variant="ghost" asChild>
              <a href="mailto:support@genofx.com" aria-label="Contact support">
                Contact Support
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default PolarCheckoutCallback;
