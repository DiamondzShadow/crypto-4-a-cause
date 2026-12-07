import { useState } from "react";
import { Copy, Check, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { DonorOnboardingData } from "@/pages/DonorOnboarding";

interface DonorWalletStepProps {
  formData: DonorOnboardingData;
  updateFormData: (updates: Partial<DonorOnboardingData>) => void;
}

const DonorWalletStep = ({ formData, updateFormData }: DonorWalletStepProps) => {
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();

  const handleConnectWallet = async () => {
    // Check if MetaMask is installed
    if (typeof window !== "undefined" && (window as any).ethereum) {
      try {
        const accounts = await (window as any).ethereum.request({
          method: "eth_requestAccounts",
        });
        if (accounts && accounts.length > 0) {
          updateFormData({ walletAddress: accounts[0] });
          toast({
            title: "Wallet Connected!",
            description: "Your wallet has been linked to your account.",
          });
        }
      } catch (error: any) {
        toast({
          title: "Connection Failed",
          description: error.message || "Failed to connect wallet",
          variant: "destructive",
        });
      }
    } else {
      toast({
        title: "MetaMask Not Found",
        description: "Please install MetaMask to connect your wallet",
        variant: "destructive",
      });
    }
  };

  const copyAddress = () => {
    if (formData.walletAddress) {
      navigator.clipboard.writeText(formData.walletAddress);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div>
      <div className="mb-8">
        <h2 className="m-0 font-editorial text-[36px] leading-[1.05] text-foreground">Your wallet</h2>
        <p className="m-0 mt-2 text-[16px] text-ed-muted">Link the wallet you give from, so your gifts show up in your history. You can skip this.</p>
      </div>

      <div className="space-y-8">
        {formData.walletAddress ? (
          <div className="border-y border-ed-ink py-5">
            <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">Connected wallet</p>
            <div className="mt-2 flex items-start justify-between gap-4">
              <p className="m-0 break-all font-mono text-[14px] text-ed-ink">{formData.walletAddress}</p>
              <button type="button" onClick={copyAddress} aria-label="Copy address" className="shrink-0 text-ed-muted hover:text-ed-ink">
                {copied ? <Check className="h-4 w-4 text-ed-brand" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
          </div>
        ) : (
          <>
            <Button variant="outline" onClick={handleConnectWallet} className="h-14 w-full justify-between px-6">
              Connect a browser wallet <span aria-hidden="true" className="font-editorial text-[22px] italic">→</span>
            </Button>
            <div className="space-y-1">
              <Label htmlFor="wallet">Or paste your wallet address</Label>
              <Input id="wallet" placeholder="0x…" value={formData.walletAddress} onChange={(e) => updateFormData({ walletAddress: e.target.value })} className="font-mono" />
            </div>
          </>
        )}

        <div>
          <p className="m-0 text-[11px] font-medium uppercase tracking-[0.14em] text-ed-muted">What linking does</p>
          <ul className="m-0 mt-2 list-none border-t border-ed-line p-0 text-[15px] text-[#3A352F] [&>li]:border-b [&>li]:border-ed-line [&>li]:py-3">
            <li>Your gifts from this wallet appear in your donor history.</li>
            <li>Every gift can be checked on the blockchain.</li>
            <li>The charity issues its own donation acknowledgment.</li>
          </ul>
        </div>

        <a href="https://metamask.io/download/" target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[15px] text-ed-ink underline underline-offset-4">
          No wallet yet? Get MetaMask <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
};

export default DonorWalletStep;
