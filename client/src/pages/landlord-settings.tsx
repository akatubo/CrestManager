import { useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { Header } from "@/components/layout/header";
import { BottomNavigation } from "@/components/layout/bottom-navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { 
  User, 
  Bell, 
  CreditCard, 
  Shield, 
  Mail,
  Phone,
  Key,
  AlertTriangle,
  Check,
  Settings
} from "lucide-react";

export default function LandlordSettings() {
  const { user, logoutMutation } = useAuth();
  const { toast } = useToast();
  const [emailNotifications, setEmailNotifications] = useState(true);
  const [smsNotifications, setSmsNotifications] = useState(false);
  const [maintenanceAlerts, setMaintenanceAlerts] = useState(true);
  const [paymentReminders, setPaymentReminders] = useState(true);

  const handleSaveProfile = () => {
    toast({
      title: "Profile Updated",
      description: "Your profile information has been saved successfully.",
    });
  };

  const handleSaveNotifications = () => {
    toast({
      title: "Notification Settings Updated",
      description: "Your notification preferences have been saved.",
    });
  };

  const handleChangePassword = () => {
    toast({
      title: "Password Change Requested",
      description: "Please check your email for password reset instructions.",
    });
  };

  return (
    <div className="app-container">
      <Header 
        title="Account Settings"
        subtitle="Manage your preferences"
        showNotifications={true}
        bgColor="bg-landlord"
        action={
          <Button 
            variant="ghost" 
            size="sm" 
            className="text-white hover:bg-white/20"
            onClick={() => logoutMutation.mutate()}
          >
            Sign Out
          </Button>
        }
      />

      <div className="p-4 pb-nav">
        {/* Profile Information */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <User className="w-5 h-5 mr-2 text-landlord" />
              Profile Information
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label htmlFor="name">Full Name</Label>
                <Input 
                  id="name" 
                  defaultValue={user?.name || ""} 
                  placeholder="Enter your full name"
                />
              </div>
              <div>
                <Label htmlFor="phone">Phone Number</Label>
                <Input 
                  id="phone" 
                  defaultValue={user?.phone || ""} 
                  placeholder="Enter phone number"
                />
              </div>
            </div>
            <div>
              <Label htmlFor="email">Email Address</Label>
              <Input 
                id="email" 
                type="email" 
                defaultValue={user?.email || ""} 
                placeholder="Enter email address"
              />
            </div>
            <div>
              <Label htmlFor="address">Mailing Address</Label>
              <Input 
                id="address" 
                defaultValue="" 
                placeholder="Enter your mailing address"
              />
            </div>
            <Button onClick={handleSaveProfile} className="bg-landlord text-white hover:bg-purple-700">
              <Check className="w-4 h-4 mr-2" />
              Save Profile
            </Button>
          </CardContent>
        </Card>

        {/* Notification Preferences */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <Bell className="w-5 h-5 mr-2 text-landlord" />
              Notification Preferences
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <Mail className="w-4 h-4 text-gray-600 mr-2" />
                <div>
                  <p className="font-medium text-gray-900">Email Notifications</p>
                  <p className="text-sm text-gray-500">Receive updates via email</p>
                </div>
              </div>
              <Switch 
                checked={emailNotifications} 
                onCheckedChange={setEmailNotifications}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <Phone className="w-4 h-4 text-gray-600 mr-2" />
                <div>
                  <p className="font-medium text-gray-900">SMS Notifications</p>
                  <p className="text-sm text-gray-500">Receive text message alerts</p>
                </div>
              </div>
              <Switch 
                checked={smsNotifications} 
                onCheckedChange={setSmsNotifications}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <AlertTriangle className="w-4 h-4 text-gray-600 mr-2" />
                <div>
                  <p className="font-medium text-gray-900">Maintenance Alerts</p>
                  <p className="text-sm text-gray-500">Get notified of urgent repairs</p>
                </div>
              </div>
              <Switch 
                checked={maintenanceAlerts} 
                onCheckedChange={setMaintenanceAlerts}
              />
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center">
                <CreditCard className="w-4 h-4 text-gray-600 mr-2" />
                <div>
                  <p className="font-medium text-gray-900">Payment Reminders</p>
                  <p className="text-sm text-gray-500">Remind tenants about due rent</p>
                </div>
              </div>
              <Switch 
                checked={paymentReminders} 
                onCheckedChange={setPaymentReminders}
              />
            </div>

            <Button onClick={handleSaveNotifications} variant="outline" className="w-full">
              <Check className="w-4 h-4 mr-2" />
              Save Notification Settings
            </Button>
          </CardContent>
        </Card>

        {/* Security Settings */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <Shield className="w-5 h-5 mr-2 text-landlord" />
              Security & Privacy
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between p-3 rounded-lg border">
              <div className="flex items-center">
                <Key className="w-5 h-5 text-gray-600 mr-3" />
                <div>
                  <p className="font-medium text-gray-900">Change Password</p>
                  <p className="text-sm text-gray-500">Update your account password</p>
                </div>
              </div>
              <Button variant="outline" size="sm" onClick={handleChangePassword}>
                Change
              </Button>
            </div>

            <div className="flex items-center justify-between p-3 rounded-lg border">
              <div className="flex items-center">
                <Shield className="w-5 h-5 text-gray-600 mr-3" />
                <div>
                  <p className="font-medium text-gray-900">Two-Factor Authentication</p>
                  <p className="text-sm text-gray-500">Add extra security to your account</p>
                </div>
              </div>
              <Badge variant="secondary">Not Enabled</Badge>
            </div>
          </CardContent>
        </Card>

        {/* Account Information */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="flex items-center text-gray-900">
              <Settings className="w-5 h-5 mr-2 text-landlord" />
              Account Information
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-gray-600">Account Type</span>
              <Badge className="bg-landlord text-white">Landlord</Badge>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-600">Member Since</span>
              <span className="text-gray-900">January 2024</span>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-600">Account Status</span>
              <Badge variant="default" className="bg-green-600">Active</Badge>
            </div>
            <div className="flex justify-between items-center">
              <span className="text-gray-600">Properties Owned</span>
              <span className="text-gray-900">0 properties</span>
            </div>
          </CardContent>
        </Card>

        {/* Support & Help */}
        <Card className="mb-4">
          <CardHeader>
            <CardTitle className="text-gray-900">Support & Help</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button variant="outline" className="w-full justify-start">
              <Mail className="w-4 h-4 mr-2" />
              Contact Support
            </Button>
            <Button variant="outline" className="w-full justify-start">
              <Settings className="w-4 h-4 mr-2" />
              Help Center
            </Button>
            <Button variant="outline" className="w-full justify-start">
              <AlertTriangle className="w-4 h-4 mr-2" />
              Report a Problem
            </Button>
          </CardContent>
        </Card>
      </div>

      <BottomNavigation role="landlord" active="" />
    </div>
  );
}