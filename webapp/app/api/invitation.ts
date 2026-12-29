// The token comes from the invitation email. The signed-in user can answer their own invitation without it.
export const AcceptInvitationMutation = `
  mutation AcceptInvitation($input: AcceptInvitationInput!) {
    acceptInvitation(input: $input) {
      id
    }
  }
`;

export const DeclineInvitationMutation = `
  mutation DeclineInvitation($input: DeclineInvitationInput!) {
    declineInvitation(input: $input) {
      id
    }
  }
`;
