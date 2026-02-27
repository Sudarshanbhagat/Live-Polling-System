export interface ValidationResult {
  isValid: boolean;
  error?: string;
}

export const ValidationService = {
  /**
   * Validate poll creation input
   */
  validatePollCreation(data: any): ValidationResult {
    // Type check
    if (!data || typeof data !== 'object') {
      return { isValid: false, error: 'Invalid data format' };
    }

    // Question validation
    if (typeof data.question !== 'string') {
      return { isValid: false, error: 'Question must be a string' };
    }

    if (data.question.trim().length === 0) {
      return { isValid: false, error: 'Question cannot be empty' };
    }

    if (data.question.length > 500) {
      return { isValid: false, error: 'Question too long (max 500 characters)' };
    }

    // Options validation
    if (!Array.isArray(data.options)) {
      return { isValid: false, error: 'Options must be an array' };
    }

    if (data.options.length < 2) {
      return { isValid: false, error: 'At least 2 options required' };
    }

    if (data.options.length > 10) {
      return { isValid: false, error: 'Maximum 10 options allowed' };
    }

    for (let i = 0; i < data.options.length; i++) {
      if (typeof data.options[i] !== 'string' || data.options[i].trim().length === 0) {
        return { isValid: false, error: `Option ${i + 1} cannot be empty` };
      }
      if (data.options[i].length > 200) {
        return { isValid: false, error: `Option ${i + 1} too long (max 200 characters)` };
      }
    }

    // Duration validation
    if (typeof data.duration !== 'number') {
      return { isValid: false, error: 'Duration must be a number' };
    }

    if (data.duration <= 0 || data.duration > 600) {
      return { isValid: false, error: 'Duration must be between 1 and 600 seconds' };
    }

    if (!Number.isInteger(data.duration)) {
      return { isValid: false, error: 'Duration must be an integer' };
    }

    // Correct option index validation
    if (data.correctOptionIndex !== undefined && data.correctOptionIndex !== null) {
      if (typeof data.correctOptionIndex !== 'number') {
        return { isValid: false, error: 'Correct option index must be a number' };
      }
      if (data.correctOptionIndex < 0 || data.correctOptionIndex >= data.options.length) {
        return { isValid: false, error: 'Correct option index out of bounds' };
      }
    }

    return { isValid: true };
  },

  /**
   * Validate vote submission input
   */
  validateVoteSubmission(data: any): ValidationResult {
    if (!data || typeof data !== 'object') {
      return { isValid: false, error: 'Invalid data format' };
    }

    // Poll ID validation
    if (typeof data.pollId !== 'string' || data.pollId.trim().length === 0) {
      return { isValid: false, error: 'Invalid poll ID' };
    }

    // Student name validation
    if (typeof data.studentName !== 'string' || data.studentName.trim().length === 0) {
      return { isValid: false, error: 'Student name cannot be empty' };
    }

    if (data.studentName.length > 100) {
      return { isValid: false, error: 'Student name too long (max 100 characters)' };
    }

    // Option index validation
    if (typeof data.optionIndex !== 'number') {
      return { isValid: false, error: 'Option index must be a number' };
    }

    if (!Number.isInteger(data.optionIndex) || data.optionIndex < 0) {
      return { isValid: false, error: 'Option index must be a non-negative integer' };
    }

    return { isValid: true };
  },

  /**
   * Validate participant join input
   */
  validateParticipantJoin(data: any): ValidationResult {
    if (typeof data !== 'string' || data.trim().length === 0) {
      return { isValid: false, error: 'Name cannot be empty' };
    }

    if (data.length > 100) {
      return { isValid: false, error: 'Name too long (max 100 characters)' };
    }

    return { isValid: true };
  },

  /**
   * Validate chat message input
   */
  validateChatMessage(data: any): ValidationResult {
    if (typeof data !== 'string') {
      return { isValid: false, error: 'Message must be a string' };
    }

    if (data.trim().length === 0) {
      return { isValid: false, error: 'Message cannot be empty' };
    }

    if (data.length > 1000) {
      return { isValid: false, error: 'Message too long (max 1000 characters)' };
    }

    return { isValid: true };
  },
};
