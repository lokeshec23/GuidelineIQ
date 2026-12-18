// src/pages/Auth/RegisterPage.jsx

import React, { useState } from "react";
import { Form, Input, Button, Card, Typography } from "antd";
import { showToast } from "../../utils/toast";
import {
  UserOutlined,
  LockOutlined,
  MailOutlined,
  UserAddOutlined,
} from "@ant-design/icons";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { useNavigate, Link } from "react-router-dom";
import { Sun, Moon } from "../../components/common/LucideIcons";

const { Title, Text } = Typography;

// Reusable Logo component
const Logo = () => (
  <div className="text-center mb-6">
    <img src="/gc_logo.svg" alt="GuidelineIQ Logo" className="ld-brand-logo h-10 mx-auto" />
  </div>
);

const RegisterPage = () => {
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm();
  const { register } = useAuth();
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const onFinish = async (values) => {
    setLoading(true);
    const success = await register(
      values.username,
      values.email,
      values.password
    );
    setLoading(false);

    if (success) {
      // Delay navigation to allow user to see success message
      setTimeout(() => {
        navigate("/login");
      }, 1500);
    }
  };

  const handleFormError = (errorInfo) => {
    // Show toast for first validation error
    if (errorInfo.errorFields && errorInfo.errorFields.length > 0) {
      const firstError = errorInfo.errorFields[0];
      if (firstError.errors && firstError.errors.length > 0) {
        // Don't show toast for validation errors - Ant Design shows them inline
        // This is just for tracking if needed
      }
    }
  };

  return (
    <div className="auth-background">
      <button
        type="button"
        onClick={toggleTheme}
        className="ld-theme-toggle-btn fixed top-5 right-5 z-20"
        title={isDark ? "Switch to Light mode" : "Switch to Dark mode"}
        aria-label={isDark ? "Switch to Light mode" : "Switch to Dark mode"}
      >
        {isDark ? <Sun size={16} /> : <Moon size={16} />}
      </button>
      <div className="circle circle-left"></div>
      <div className="circle circle-right"></div>
      <div className="bottom-curve"></div>
      <Card className="w-full max-w-sm shadow-2xl rounded-xl login-card border-[var(--ld-gray-border)] bg-[var(--ld-surface)]">
        <Logo />
        <div className="text-center mb-4">
          <Title level={3} className="!font-poppins !text-[var(--ld-gray-dark)]">
            Create an Account
          </Title>
        </div>

        <Form
          form={form}
          name="register"
          layout="vertical"
          onFinish={onFinish}
          onFinishFailed={handleFormError}
          autoComplete="off"
        >
          <Form.Item
            label="Username"
            name="username"
            rules={[{ required: true, message: "Please choose a username!" }]}
          >
            <Input
              prefix={
                <UserOutlined className="site-form-item-icon text-gray-400" />
              }
              placeholder="Choose a username"
              size="large"
            />
          </Form.Item>

          <Form.Item
            label="Email Address"
            name="email"
            rules={[
              { required: true, message: "Please enter your email address!" },
              { type: "email", message: "Please enter a valid email address!" },
            ]}
          >
            <Input
              prefix={
                <MailOutlined className="site-form-item-icon text-gray-400" />
              }
              placeholder="Enter your email"
              size="large"
            />
          </Form.Item>

          <Form.Item
            label="Password"
            name="password"
            rules={[
              { required: true, message: "Please create a password!" },
              {
                min: 6,
                max: 16,
                message: "Password must be between 6 and 16 characters.",
              },
            ]}
            hasFeedback
          >
            <Input.Password
              prefix={
                <LockOutlined className="site-form-item-icon text-gray-400" />
              }
              placeholder="Create a password"
              size="large"
            />
          </Form.Item>

          <Form.Item
            label="Confirm Password"
            name="confirm"
            dependencies={["password"]}
            hasFeedback
            rules={[
              { required: true, message: "Please confirm your password!" },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue("password") === value) {
                    return Promise.resolve();
                  }
                  return Promise.reject(
                    new Error("The two passwords do not match!")
                  );
                },
              }),
            ]}
          >
            <Input.Password
              prefix={
                <LockOutlined className="site-form-item-icon text-gray-400" />
              }
              placeholder="Confirm your password"
              size="large"
            />
          </Form.Item>

          <Form.Item className="mt-6">
            <Button
              type="primary"
              htmlType="submit"
              icon={<UserAddOutlined />}
              loading={loading}
              size="large"
              block
              className="font-semibold"
            >
              Register
            </Button>
          </Form.Item>

          <div className="text-center mt-4">
            <Text type="secondary">
              Already have an account?{" "}
              <Link
                to="/login"
                className="font-semibold text-[var(--ld-primary)] hover:text-[var(--ld-primary-hover)] hover:underline"
              >
                Log in here
              </Link>
            </Text>
          </div>
        </Form>
      </Card>
    </div>
  );
};

export default RegisterPage;
