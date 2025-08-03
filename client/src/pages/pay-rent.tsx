import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";
import { insertPaymentSchema } from "@shared/schema";
import { z } from "zod";
import { Lock } from "lucide-react";

const paymentSchema = insertPaymentSchema.extend({
  cardNumber: z.string().optional(),
  expiryDate: z.string().optional(),
  cvv: z.string().optional(),
  cardholderName: z.string().optional(),
});

type PaymentForm = z.infer<typeof paymentSchema>;

export default function PayRent() {
  const [, setLocation] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const { data: stats } = useQuery<any>({
    queryKey: ["/api/dashboard/stats"],
  });

  const currentDate = new Date();
  const currentMonth = currentDate.toLocaleDateString('en-US', { 
    year: 'numeric', 
    month: 'long' 
  });

  const monthlyRent = stats?.unit?.rentAmount ? parseFloat(stats.unit.rentAmount) : 450000;

  const form = useForm<PaymentForm>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      unitId: "",
      amount: "0",
      paymentMethod: "card",
      period: currentMonth,
      cardNumber: "",
      expiryDate: "",
      cvv: "",
      cardholderName: "",
    },
  });

  // Update form values when stats data is loaded
  if (stats?.unit) {
    if (form.getValues("unitId") !== stats.unit.id) {
      form.setValue("unitId", stats.unit.id);
    }
    if (form.getValues("amount") !== monthlyRent.toString()) {
      form.setValue("amount", monthlyRent.toString());
    }
  }

  const paymentMutation = useMutation({
    mutationFn: async (data: PaymentForm) => {
      const { cardNumber, expiryDate, cvv, cardholderName, ...paymentData } = data;
      const response = await apiRequest("POST", "/api/payments", paymentData);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Payment Successful",
        description: "Your rent payment has been processed successfully.",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/payments"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
      setLocation("/tenant");
    },
    onError: (error: Error) => {
      toast({
        title: "Payment Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: PaymentForm) => {
    // Ensure we have unit data
    if (!stats?.unit?.id) {
      toast({
        title: "Error",
        description: "Unable to identify your unit. Please contact support.",
        variant: "destructive",
      });
      return;
    }

    // In a real app, this would integrate with Stripe or another payment processor
    const paymentData = {
      ...data,
      unitId: stats.unit.id,
      amount: monthlyRent.toString(),
    };
    paymentMutation.mutate(paymentData);
  };

  return (
    <div className="app-container">
      <Header title="Pay Rent" showBack={true} />

      <div className="p-4 pb-6">
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          {/* Payment Summary */}
          <Card>
            <CardContent className="p-4">
              <h2 className="text-lg font-semibold text-gray-900 mb-4">Payment Summary</h2>
              <div className="space-y-3">
                <div className="flex justify-between">
                  <span className="text-gray-600">Unit</span>
                  <span className="font-medium">{stats?.unit?.unitNumber || "N/A"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">Property</span>
                  <span className="font-medium">Your Property</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-gray-600">Rent Period</span>
                  <span className="font-medium">{currentMonth}</span>
                </div>
                <div className="flex justify-between border-t pt-3">
                  <span className="text-lg font-semibold text-gray-900">Total Amount</span>
                  <span className="text-lg font-bold text-success">₦{monthlyRent.toLocaleString()}</span>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Payment Method */}
          <Card>
            <CardContent className="p-4">
              <h3 className="font-semibold text-gray-900 mb-3">Payment Method</h3>
              <RadioGroup
                value={form.watch("paymentMethod")}
                onValueChange={(value) => form.setValue("paymentMethod", value as any)}
                className="space-y-3"
              >
                <div className="flex items-center space-x-2 p-3 border rounded-lg">
                  <RadioGroupItem value="card" id="card" />
                  <Label htmlFor="card" className="flex items-center cursor-pointer">
                    <span className="ml-2 font-medium">Debit/Credit Card</span>
                  </Label>
                </div>
                <div className="flex items-center space-x-2 p-3 border rounded-lg">
                  <RadioGroupItem value="bank_transfer" id="bank" />
                  <Label htmlFor="bank" className="flex items-center cursor-pointer">
                    <span className="ml-2 font-medium">Bank Transfer</span>
                  </Label>
                </div>
                <div className="flex items-center space-x-2 p-3 border rounded-lg">
                  <RadioGroupItem value="other" id="paystack" />
                  <Label htmlFor="paystack" className="flex items-center cursor-pointer">
                    <span className="ml-2 font-medium">Paystack</span>
                  </Label>
                </div>
              </RadioGroup>
            </CardContent>
          </Card>

          {/* Card Details Form */}
          {form.watch("paymentMethod") === "card" && (
            <Card>
              <CardContent className="p-4">
                <h3 className="font-semibold text-gray-900 mb-3">Card Details</h3>
                <div className="space-y-4">
                  <div>
                    <Label htmlFor="cardNumber">Card Number</Label>
                    <Input
                      id="cardNumber"
                      placeholder="1234 5678 9012 3456"
                      {...form.register("cardNumber")}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label htmlFor="expiryDate">Expiry Date</Label>
                      <Input
                        id="expiryDate"
                        placeholder="MM/YY"
                        {...form.register("expiryDate")}
                      />
                    </div>
                    <div>
                      <Label htmlFor="cvv">CVV</Label>
                      <Input
                        id="cvv"
                        placeholder="123"
                        {...form.register("cvv")}
                      />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="cardholderName">Cardholder Name</Label>
                    <Input
                      id="cardholderName"
                      placeholder={user?.name || ""}
                      {...form.register("cardholderName")}
                    />
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Payment Button */}
          <Button
            type="submit"
            className="w-full bg-tenant text-white py-4 text-lg font-semibold hover:bg-green-700"
            disabled={paymentMutation.isPending}
          >
            {paymentMutation.isPending 
              ? "Processing..." 
              : `Pay ₦${monthlyRent.toLocaleString()}`
            }
          </Button>

          <div className="text-center">
            <p className="text-xs text-gray-500 flex items-center justify-center">
              <Lock className="w-3 h-3 mr-1" />
              Your payment information is secure and encrypted
            </p>
          </div>
        </form>
      </div>
    </div>
  );
}
