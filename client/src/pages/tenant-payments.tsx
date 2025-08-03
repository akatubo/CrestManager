import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckCircle, CreditCard, Calendar } from "lucide-react";

export default function TenantPayments() {
  const { user } = useAuth();

  const { data: payments = [] } = useQuery<any[]>({
    queryKey: ["/api/payments"],
  });

  const { data: stats } = useQuery<any>({
    queryKey: ["/api/dashboard/stats"],
  });

  return (
    <div className="app-container">
      <Header 
        title="Payment History"
        showBack={true}
        bgColor="bg-tenant"
      />

      <div className="p-4 pb-nav">
        {/* Payment Summary */}
        <Card className="mb-4">
          <CardContent className="p-4">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Payment Summary</h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="text-center">
                <p className="text-2xl font-bold text-success">{payments.length}</p>
                <p className="text-sm text-gray-600">Total Payments</p>
              </div>
              <div className="text-center">
                <p className="text-2xl font-bold text-tenant">
                  ₦{payments.reduce((sum, p) => sum + parseFloat(p.amount || '0'), 0).toLocaleString()}
                </p>
                <p className="text-sm text-gray-600">Total Paid</p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Payment History */}
        <div className="space-y-3">
          {payments.length > 0 ? (
            payments.map((payment) => (
              <Card key={payment.id}>
                <CardContent className="p-4">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center space-x-3">
                      <div className="w-10 h-10 bg-success rounded-full flex items-center justify-center">
                        <CheckCircle className="w-5 h-5 text-white" />
                      </div>
                      <div>
                        <p className="font-medium text-gray-900">Rent Payment</p>
                        <p className="text-sm text-gray-600">{payment.period}</p>
                      </div>
                    </div>
                    <Badge className="status-closed">
                      {payment.status}
                    </Badge>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4 text-sm">
                    <div className="flex items-center space-x-2">
                      <CreditCard className="w-4 h-4 text-gray-400" />
                      <span className="text-gray-600">
                        {payment.paymentMethod === 'bank_transfer' ? 'Bank Transfer' : 
                         payment.paymentMethod === 'card' ? 'Card Payment' : payment.paymentMethod}
                      </span>
                    </div>
                    <div className="flex items-center space-x-2">
                      <Calendar className="w-4 h-4 text-gray-400" />
                      <span className="text-gray-600">
                        {new Date(payment.paymentDate).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                  
                  <div className="mt-3 pt-3 border-t border-gray-200 flex justify-between items-center">
                    <span className="text-lg font-bold text-gray-900">
                      ₦{parseFloat(payment.amount).toLocaleString()}
                    </span>
                    <span className="text-xs text-gray-500 font-mono">
                      {payment.reference}
                    </span>
                  </div>
                </CardContent>
              </Card>
            ))
          ) : (
            <Card>
              <CardContent className="p-8 text-center">
                <CreditCard className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                <p className="text-gray-600">No payment history yet</p>
                <p className="text-sm text-gray-500 mt-2">Your payments will appear here once processed</p>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <BottomNavigation role="tenant" active="profile" />
    </div>
  );
}