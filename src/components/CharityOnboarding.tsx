import { motion } from "framer-motion";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Check, Shield, Zap, Globe, DollarSign, BarChart3 } from "lucide-react";

const CharityOnboarding = () => {
  const benefits = [
    { icon: Globe, title: "Global Reach", description: "Accept donations from anywhere in the world" },
    { icon: Zap, title: "Instant Transfers", description: "Receive funds in seconds, not days" },
    { icon: DollarSign, title: "Fiat Conversion", description: "Convert to USD, EUR, or local currency" },
    { icon: Shield, title: "Fully Verified", description: "Trust badges for donor confidence" },
    { icon: BarChart3, title: "Analytics", description: "Track donations and donor engagement" },
    { icon: Check, title: "Zero Fees", description: "No platform fees for charities" },
  ];

  return (
    <section className="py-24 bg-hero-gradient relative overflow-hidden">
      {/* Background Pattern */}
      <div className="absolute inset-0 opacity-10">
        <div className="absolute top-0 left-0 w-96 h-96 bg-white rounded-full blur-3xl -translate-x-1/2 -translate-y-1/2" />
        <div className="absolute bottom-0 right-0 w-96 h-96 bg-gold-400 rounded-full blur-3xl translate-x-1/2 translate-y-1/2" />
      </div>

      <div className="container mx-auto px-4 relative z-10">
        <div className="grid lg:grid-cols-2 gap-12 items-center">
          {/* Left Content */}
          <motion.div
            initial={{ opacity: 0, x: -30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <span className="inline-block px-4 py-1.5 bg-white/20 text-white rounded-full text-sm font-medium mb-6">
              For Charities
            </span>
            <h2 className="font-editorial text-[44px] leading-[1.05] sm:text-4xl md:text-5xl text-white mb-6 leading-tight">
              Onboard Your Charity to{" "}
              <span className="text-gold-300">Web3 Giving</span>
            </h2>
            <p className="text-white/80 text-lg mb-8 leading-relaxed">
              Join the future of charitable giving. Accept cryptocurrency donations and convert them 
              seamlessly to fiat for your programs. Transparent, efficient, and powerful.
            </p>
            
            <div className="flex flex-col sm:flex-row gap-4">
              <Link to="/apply">
                <Button variant="hero" size="lg">
                  Apply Now
                </Button>
              </Link>
              <Button variant="heroOutline" size="lg">
                Learn More
              </Button>
            </div>
          </motion.div>

          {/* Right - Benefits Grid */}
          <motion.div
            initial={{ opacity: 0, x: 30 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="grid grid-cols-2 gap-4"
          >
            {benefits.map((benefit, index) => (
              <motion.div
                key={benefit.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ duration: 0.4, delay: 0.3 + index * 0.1 }}
                className="glass-dark rounded-none p-5 hover:bg-white/15 transition-all duration-300"
              >
                <benefit.icon className="w-8 h-8 text-gold-400 mb-3" />
                <h3 className="font-display text-white mb-1">{benefit.title}</h3>
                <p className="text-white/60 text-sm">{benefit.description}</p>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </div>
    </section>
  );
};

export default CharityOnboarding;
