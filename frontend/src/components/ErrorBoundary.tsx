import React from "react";
import { AlertCircle } from "lucide-react";
import { Button } from "./ui/Button";
import { Card } from "./ui/Card";

interface ErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string;
  fullScreen?: boolean;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message =
      error instanceof Error && error.message
        ? error.message
        : "An unexpected rendering error occurred.";
    return { hasError: true, message };
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, message: "" });
    }
  }

  handleReset = () => {
    this.setState({ hasError: false, message: "" });
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const content = (
      <Card
        variant="surface"
        className="mx-auto flex max-w-md flex-col items-center gap-3 p-6 text-center"
      >
        <AlertCircle className="h-6 w-6 text-[var(--danger)]" />
        <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text)]">
          Something went wrong
        </h2>
        <p className="text-[13px] text-[var(--text-secondary)]">
          {this.state.message}
        </p>
        <div className="mt-2 flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={this.handleReset}>
            Try again
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => window.location.reload()}
          >
            Reload page
          </Button>
        </div>
      </Card>
    );

    if (this.props.fullScreen) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--background)] p-5">
          {content}
        </div>
      );
    }

    return <div className="py-12">{content}</div>;
  }
}
